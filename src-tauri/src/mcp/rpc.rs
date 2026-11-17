//! JSON-RPC 2.0 handling for MCP. Rust has no tool table: everything a tool, resource or prompt
//! does is delegated to a [`Backend`] (the webview bridge in the app, a fake in tests), and
//! `tools/list` and friends are served from the catalogue the webview registered.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Map, Value};

use super::limits;

pub const PROTOCOL_VERSIONS: [&str; 3] = ["2025-06-18", "2025-03-26", "2024-11-05"];
/// Per-call wait when the catalogue gives no `timeoutMs`.
pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(30);
/// Upper bound for a catalogue-supplied `timeoutMs` (ten minutes).
const MAX_TIMEOUT: Duration = Duration::from_secs(600);
const STARTING: &str = "Waveformer is still starting, retry in a moment.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Tool,
    Resource,
    Prompt,
}

/// One unit of work handed to the webview.
#[derive(Debug, Clone)]
pub struct BridgeRequest {
    pub kind: Kind,
    /// Tool name, resource URI or prompt name.
    pub name: String,
    pub args: Value,
    /// `R`, `W`, `D` or `Ui` for tools; `R` for resources and prompts.
    pub class: String,
    pub timeout: Duration,
}

/// What the JSON-RPC layer needs from the outside world.
pub trait Backend: Send + Sync {
    /// The registered catalogue, or None while the window is still starting.
    fn catalogue(&self) -> Option<Arc<Catalogue>>;
    /// Runs one request in the webview and waits for its reply (blocking).
    fn call(&self, request: BridgeRequest) -> Result<Value, String>;
    /// Counts one write call against the rate limit; Err carries `retry_after_s`.
    fn take_write(&self) -> Result<(), u64>;
    /// An `initialize` handshake happened (feeds the "clients" figure in the status).
    fn note_initialize(&self) {}
}

struct ToolMeta {
    class: String,
    timeout: Duration,
    /// Property names of the tool's input schema, used to map camelCase keys onto snake_case ones.
    props: HashSet<String>,
}

/// What the webview registered with `mcp_register`.
pub struct Catalogue {
    tools: Vec<Value>,
    resources: Vec<Value>,
    templates: Vec<Value>,
    prompts: Vec<Value>,
    instructions: String,
    tool_meta: HashMap<String, ToolMeta>,
}

impl Catalogue {
    /// Parses `{tools, resources, prompts, instructions}`. Resources with a `uriTemplate` (and
    /// anything under an optional `resourceTemplates` array) are served as templates.
    pub fn from_value(value: &Value) -> Result<Self, String> {
        let list = |key: &str| -> Result<Vec<Value>, String> {
            match value.get(key) {
                None | Some(Value::Null) => Ok(vec![]),
                Some(Value::Array(items)) => Ok(items.clone()),
                Some(_) => Err(format!("catalogue.{key} must be an array")),
            }
        };
        let mut tools = Vec::new();
        let mut tool_meta = HashMap::new();
        for mut tool in list("tools")? {
            let name = tool.get("name").and_then(Value::as_str).filter(|n| !n.is_empty()).ok_or("every tool needs a name")?.to_string();
            let class = tool.get("class").and_then(Value::as_str).unwrap_or("W").to_string();
            let timeout = tool
                .get("timeoutMs")
                .and_then(Value::as_u64)
                .map_or(DEFAULT_TIMEOUT, Duration::from_millis)
                .min(MAX_TIMEOUT);
            let props = tool
                .pointer("/inputSchema/properties")
                .and_then(Value::as_object)
                .map(|p| p.keys().cloned().collect())
                .unwrap_or_default();
            if let Some(object) = tool.as_object_mut() {
                // `class` and `timeoutMs` are ours, not part of the MCP tool shape.
                object.remove("class");
                object.remove("timeoutMs");
                if !object.contains_key("inputSchema") {
                    object.insert("inputSchema".into(), json!({"type": "object"}));
                }
                if class == "R" {
                    let annotations = object.entry("annotations").or_insert_with(|| json!({}));
                    if let Some(a) = annotations.as_object_mut() {
                        a.entry("readOnlyHint").or_insert(json!(true));
                    }
                }
            }
            tools.push(tool);
            tool_meta.insert(name, ToolMeta { class, timeout, props });
        }
        let mut resources = Vec::new();
        let mut templates = list("resourceTemplates")?;
        for mut resource in list("resources")? {
            // The webview marks templates as `{ uri, template: true }`; MCP lists them with `uriTemplate`.
            if resource.get("template").and_then(Value::as_bool) == Some(true) {
                if let Some(obj) = resource.as_object_mut() {
                    obj.remove("template");
                    if let Some(uri) = obj.remove("uri") {
                        obj.entry("uriTemplate").or_insert(uri);
                    }
                }
            }
            if resource.get("uriTemplate").is_some() {
                templates.push(resource);
            } else {
                resources.push(resource);
            }
        }
        Ok(Self {
            tools,
            resources,
            templates,
            prompts: list("prompts")?,
            instructions: value.get("instructions").and_then(Value::as_str).unwrap_or("").to_string(),
            tool_meta,
        })
    }

    /// The resource definition a URI belongs to (an exact URI, or a template's fixed prefix).
    fn resource_mime(&self, uri: &str) -> Option<Option<String>> {
        let mime = |def: &Value| def.get("mimeType").and_then(Value::as_str).map(str::to_string);
        if let Some(def) = self.resources.iter().find(|r| r.get("uri").and_then(Value::as_str) == Some(uri)) {
            return Some(mime(def));
        }
        self.templates.iter().find(|t| {
            let template = t.get("uriTemplate").and_then(Value::as_str).unwrap_or("");
            let prefix = template.split('{').next().unwrap_or("");
            !prefix.is_empty() && uri.len() > prefix.len() && uri.starts_with(prefix)
        }).map(mime)
    }
}

/// The result of one HTTP request body. A notification (or a batch of them) answers with no body.
#[derive(Debug, Clone, PartialEq)]
pub enum Outcome {
    Json(String),
    Accepted,
}

fn ok(id: &Value, result: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "result": result})
}

fn err(id: &Value, code: i64, message: &str) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": message}})
}

fn text_result(text: impl Into<String>, is_error: bool) -> Value {
    json!({"content": [{"type": "text", "text": text.into()}], "isError": is_error})
}

/// camelCase -> snake_case (`docId` -> `doc_id`).
fn snake_case(key: &str) -> String {
    let mut out = String::new();
    for (index, ch) in key.chars().enumerate() {
        if ch.is_ascii_uppercase() {
            if index > 0 {
                out.push('_');
            }
            out.push(ch.to_ascii_lowercase());
        } else {
            out.push(ch);
        }
    }
    out
}

/// A top-level key the tool does not know but whose snake_case form it does is renamed
/// (`docId` -> `doc_id`). Nothing else is touched; the webview validates the rest.
fn normalize_args(args: Value, props: &HashSet<String>) -> Value {
    let Value::Object(map) = args else { return args };
    let mut out = Map::new();
    for (key, value) in map {
        let renamed = if props.contains(&key) { key } else {
            let snake = snake_case(&key);
            if props.contains(&snake) { snake } else { key }
        };
        out.entry(renamed).or_insert(value);
    }
    Value::Object(out)
}

/// The webview's tool result as MCP content. It normally already is `{content: [...]}`; a bare
/// string or JSON value is wrapped as text.
fn tool_content(result: Value) -> Value {
    if result.get("content").is_some_and(Value::is_array) {
        return result;
    }
    match result {
        Value::String(text) => text_result(text, false),
        other => text_result(other.to_string(), false),
    }
}

fn resource_contents(uri: &str, mime: Option<String>, result: Value) -> Value {
    if result.get("contents").is_some_and(Value::is_array) {
        return result;
    }
    match result {
        Value::String(text) => json!({"contents": [{"uri": uri, "mimeType": mime.unwrap_or_else(|| "text/plain".into()), "text": text}]}),
        other => json!({"contents": [{"uri": uri, "mimeType": "application/json", "text": serde_json::to_string_pretty(&other).unwrap_or_default()}]}),
    }
}

fn prompt_result(result: Value) -> Value {
    if result.get("messages").is_some_and(Value::is_array) {
        return result;
    }
    let text = match result {
        Value::String(text) => text,
        other => other.to_string(),
    };
    json!({"messages": [{"role": "user", "content": {"type": "text", "text": text}}]})
}

fn call_tool(id: &Value, params: &Value, backend: &dyn Backend) -> Value {
    let Some(name) = params.get("name").and_then(Value::as_str) else {
        return err(id, -32602, "A tool name is required.");
    };
    let Some(catalogue) = backend.catalogue() else {
        return ok(id, text_result(STARTING, true));
    };
    let Some(meta) = catalogue.tool_meta.get(name) else {
        return err(id, -32602, &format!("Unknown tool '{name}'. Use tools/list."));
    };
    let args = match params.get("arguments") {
        None | Some(Value::Null) => json!({}),
        Some(object @ Value::Object(_)) => object.clone(),
        Some(_) => return err(id, -32602, "arguments must be an object."),
    };
    if matches!(meta.class.as_str(), "W" | "D") {
        if let Err(retry) = backend.take_write() {
            return ok(id, text_result(limits::rate_limited_text(retry), true));
        }
    }
    let request = BridgeRequest {
        kind: Kind::Tool,
        name: name.to_string(),
        args: normalize_args(args, &meta.props),
        class: meta.class.clone(),
        timeout: meta.timeout,
    };
    match backend.call(request) {
        Ok(result) => ok(id, limits::cap_tool_result(tool_content(result))),
        Err(message) => ok(id, text_result(message, true)),
    }
}

fn read_resource(id: &Value, params: &Value, backend: &dyn Backend) -> Value {
    let Some(uri) = params.get("uri").and_then(Value::as_str) else {
        return err(id, -32602, "uri is required.");
    };
    let Some(catalogue) = backend.catalogue() else {
        return err(id, -32002, STARTING);
    };
    let Some(mime) = catalogue.resource_mime(uri) else {
        return err(id, -32002, &format!("Unknown resource '{uri}'. Use resources/list."));
    };
    let request = BridgeRequest {
        kind: Kind::Resource,
        name: uri.to_string(),
        args: json!({"uri": uri}),
        class: "R".into(),
        timeout: DEFAULT_TIMEOUT,
    };
    match backend.call(request) {
        Ok(result) => ok(id, resource_contents(uri, mime, result)),
        Err(message) => err(id, -32603, &message),
    }
}

fn get_prompt(id: &Value, params: &Value, backend: &dyn Backend) -> Value {
    let Some(name) = params.get("name").and_then(Value::as_str) else {
        return err(id, -32602, "A prompt name is required.");
    };
    let Some(catalogue) = backend.catalogue() else {
        return err(id, -32002, STARTING);
    };
    if !catalogue.prompts.iter().any(|p| p.get("name").and_then(Value::as_str) == Some(name)) {
        return err(id, -32602, &format!("Unknown prompt '{name}'. Use prompts/list."));
    }
    let request = BridgeRequest {
        kind: Kind::Prompt,
        name: name.to_string(),
        args: params.get("arguments").cloned().unwrap_or_else(|| json!({})),
        class: "R".into(),
        timeout: DEFAULT_TIMEOUT,
    };
    match backend.call(request) {
        Ok(result) => ok(id, prompt_result(result)),
        Err(message) => err(id, -32603, &message),
    }
}

fn initialize(id: &Value, params: &Value, backend: &dyn Backend, version: &str) -> Value {
    let requested = params.get("protocolVersion").and_then(Value::as_str).unwrap_or("");
    let negotiated = PROTOCOL_VERSIONS.iter().find(|v| **v == requested).copied().unwrap_or(PROTOCOL_VERSIONS[0]);
    backend.note_initialize();
    let instructions = backend
        .catalogue()
        .map_or_else(|| STARTING.to_string(), |c| c.instructions.clone());
    ok(
        id,
        json!({
            "protocolVersion": negotiated,
            "capabilities": {"tools": {"listChanged": false}, "resources": {}, "prompts": {}},
            "serverInfo": {"name": "waveformer", "title": "Waveformer", "version": version},
            "instructions": instructions,
        }),
    )
}

/// Handles one JSON-RPC message; None for a notification.
fn handle_message(message: &Value, backend: &dyn Backend, version: &str) -> Option<Value> {
    if !message.is_object() {
        return Some(err(&Value::Null, -32600, "A request must be a JSON object."));
    }
    // No id means a notification (notifications/initialized and so on): never answered.
    let id = message.get("id").cloned()?;
    let method = message.get("method").and_then(Value::as_str).unwrap_or("");
    let params = message.get("params").cloned().unwrap_or(Value::Null);
    let catalogue = || backend.catalogue();
    Some(match method {
        "initialize" => initialize(&id, &params, backend, version),
        "ping" => ok(&id, json!({})),
        "tools/list" => ok(&id, json!({"tools": catalogue().map_or_else(Vec::new, |c| c.tools.clone())})),
        "tools/call" => call_tool(&id, &params, backend),
        "resources/list" => ok(&id, json!({"resources": catalogue().map_or_else(Vec::new, |c| c.resources.clone())})),
        "resources/templates/list" => ok(&id, json!({"resourceTemplates": catalogue().map_or_else(Vec::new, |c| c.templates.clone())})),
        "resources/read" => read_resource(&id, &params, backend),
        "prompts/list" => ok(&id, json!({"prompts": catalogue().map_or_else(Vec::new, |c| c.prompts.clone())})),
        "prompts/get" => get_prompt(&id, &params, backend),
        _ => err(&id, -32601, "Method not supported."),
    })
}

/// Handles one request body: a JSON-RPC message or a batch (array) of them.
pub fn handle(body: &str, backend: &dyn Backend, version: &str) -> Outcome {
    let Ok(message) = serde_json::from_str::<Value>(body) else {
        return Outcome::Json(err(&Value::Null, -32700, "Couldn't parse the JSON.").to_string());
    };
    if let Value::Array(items) = &message {
        if items.is_empty() {
            return Outcome::Json(err(&Value::Null, -32600, "An empty batch is not allowed.").to_string());
        }
        let replies: Vec<Value> = items.iter().filter_map(|m| handle_message(m, backend, version)).collect();
        return if replies.is_empty() { Outcome::Accepted } else { Outcome::Json(Value::Array(replies).to_string()) };
    }
    handle_message(&message, backend, version).map_or(Outcome::Accepted, |reply| Outcome::Json(reply.to_string()))
}

#[cfg(test)]
pub(crate) mod testing {
    use super::*;
    use std::sync::Mutex;

    type ReplyFn = Box<dyn Fn(&BridgeRequest) -> Result<Value, String> + Send + Sync>;

    /// A backend that records requests and answers from a closure.
    pub struct FakeBackend {
        pub catalogue: Mutex<Option<Arc<Catalogue>>>,
        pub calls: Mutex<Vec<BridgeRequest>>,
        pub reply: ReplyFn,
        pub limiter: limits::WriteLimiter,
    }

    impl FakeBackend {
        pub fn new(catalogue: Option<Value>, reply: impl Fn(&BridgeRequest) -> Result<Value, String> + Send + Sync + 'static) -> Self {
            Self {
                catalogue: Mutex::new(catalogue.map(|c| Arc::new(Catalogue::from_value(&c).unwrap()))),
                calls: Mutex::new(vec![]),
                reply: Box::new(reply),
                limiter: limits::WriteLimiter::new(),
            }
        }
    }

    impl Backend for FakeBackend {
        fn catalogue(&self) -> Option<Arc<Catalogue>> {
            self.catalogue.lock().unwrap().clone()
        }
        fn call(&self, request: BridgeRequest) -> Result<Value, String> {
            let reply = (self.reply)(&request);
            self.calls.lock().unwrap().push(request);
            reply
        }
        fn take_write(&self) -> Result<(), u64> {
            self.limiter.take(std::time::Instant::now())
        }
    }

    pub fn sample_catalogue() -> Value {
        json!({
            "instructions": "Use waveformer_guide first.",
            "tools": [
                {"name": "list_docs", "description": "List tabs", "inputSchema": {"type": "object", "properties": {}}, "class": "R"},
                {"name": "set_wave", "description": "Set a wave", "inputSchema": {"type": "object", "properties": {"doc_id": {"type": "string"}, "signal_name": {"type": "string"}}}, "class": "W", "timeoutMs": 120000},
                {"name": "close_doc", "description": "Close", "inputSchema": {"type": "object"}, "class": "D"}
            ],
            "resources": [
                {"uri": "waveformer://guide/overview", "name": "Overview", "mimeType": "text/markdown"},
                {"uriTemplate": "waveformer://doc/{doc_id}", "name": "Doc", "mimeType": "application/json"}
            ],
            "prompts": [{"name": "explain", "description": "Explain a diagram"}]
        })
    }
}

#[cfg(test)]
mod tests {
    use super::testing::*;
    use super::*;

    fn run(backend: &FakeBackend, body: Value) -> Value {
        match handle(&body.to_string(), backend, "9.9.9") {
            Outcome::Json(text) => serde_json::from_str(&text).unwrap(),
            Outcome::Accepted => Value::Null,
        }
    }

    fn echo() -> FakeBackend {
        FakeBackend::new(Some(sample_catalogue()), |r| Ok(json!({"content": [{"type": "text", "text": format!("{}:{}", r.name, r.args)}]})))
    }

    #[test]
    fn initialize_negotiates_version_and_carries_instructions_and_server_info() {
        let backend = echo();
        let response = run(&backend, json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}));
        assert_eq!(response["result"]["protocolVersion"], "2025-03-26");
        assert_eq!(response["result"]["serverInfo"]["name"], "waveformer");
        assert_eq!(response["result"]["serverInfo"]["version"], "9.9.9");
        assert_eq!(response["result"]["instructions"], "Use waveformer_guide first.");
        let unknown = run(&backend, json!({"jsonrpc":"2.0","id":2,"method":"initialize","params":{"protocolVersion":"1999-01-01"}}));
        assert_eq!(unknown["result"]["protocolVersion"], PROTOCOL_VERSIONS[0]);
    }

    #[test]
    fn ping_answers_and_notifications_get_no_body() {
        let backend = echo();
        assert_eq!(run(&backend, json!({"jsonrpc":"2.0","id":7,"method":"ping"}))["result"], json!({}));
        assert_eq!(handle(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#, &backend, "v"), Outcome::Accepted);
        assert_eq!(handle(r#"[{"jsonrpc":"2.0","method":"notifications/initialized"}]"#, &backend, "v"), Outcome::Accepted);
    }

    #[test]
    fn tools_list_serves_the_catalogue_without_private_fields() {
        let backend = echo();
        let response = run(&backend, json!({"jsonrpc":"2.0","id":1,"method":"tools/list"}));
        let tools = response["result"]["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 3);
        assert!(tools.iter().all(|t| t.get("class").is_none() && t.get("timeoutMs").is_none()));
        assert_eq!(tools[0]["annotations"]["readOnlyHint"], true);
        assert!(tools[1].get("annotations").is_none());
    }

    #[test]
    fn before_registration_lists_are_empty_and_calls_say_the_app_is_starting() {
        let backend = FakeBackend::new(None, |_| Ok(json!(null)));
        assert_eq!(run(&backend, json!({"jsonrpc":"2.0","id":1,"method":"tools/list"}))["result"]["tools"], json!([]));
        let call = run(&backend, json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_docs"}}));
        assert_eq!(call["result"]["isError"], true);
        assert!(call["result"]["content"][0]["text"].as_str().unwrap().contains("still starting"));
        assert!(run(&backend, json!({"jsonrpc":"2.0","id":3,"method":"resources/read","params":{"uri":"waveformer://state"}}))["error"]["message"].as_str().unwrap().contains("still starting"));
        assert!(backend.calls.lock().unwrap().is_empty());
        assert!(run(&backend, json!({"jsonrpc":"2.0","id":4,"method":"initialize","params":{}}))["result"]["instructions"].as_str().unwrap().contains("starting"));
    }

    #[test]
    fn tool_calls_go_to_the_bridge_with_class_timeout_and_normalized_keys() {
        let backend = echo();
        let response = run(&backend, json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"set_wave","arguments":{"docId":"d1","signalName":"clk","other":1}}}));
        assert_eq!(response["result"]["isError"], Value::Null);
        let calls = backend.calls.lock().unwrap();
        assert_eq!(calls[0].kind, Kind::Tool);
        assert_eq!(calls[0].class, "W");
        assert_eq!(calls[0].timeout, Duration::from_secs(120));
        assert_eq!(calls[0].args, json!({"doc_id": "d1", "signal_name": "clk", "other": 1}));
    }

    #[test]
    fn default_timeout_is_30s_and_missing_arguments_become_an_empty_object() {
        let backend = echo();
        run(&backend, json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_docs"}}));
        let calls = backend.calls.lock().unwrap();
        assert_eq!(calls[0].timeout, DEFAULT_TIMEOUT);
        assert_eq!(calls[0].args, json!({}));
    }

    #[test]
    fn unknown_tools_fail_fast_and_failures_become_tool_errors() {
        let backend = FakeBackend::new(Some(sample_catalogue()), |_| Err("boom".into()));
        let unknown = run(&backend, json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"nope"}}));
        assert_eq!(unknown["error"]["code"], -32602);
        assert!(backend.calls.lock().unwrap().is_empty());
        let failed = run(&backend, json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_docs"}}));
        assert_eq!(failed["result"]["isError"], true);
        assert_eq!(failed["result"]["content"][0]["text"], "boom");
        let bad_args = run(&backend, json!({"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_docs","arguments":[1]}}));
        assert_eq!(bad_args["error"]["code"], -32602);
    }

    #[test]
    fn bare_results_are_wrapped_as_text_and_big_ones_are_truncated() {
        let bare = FakeBackend::new(Some(sample_catalogue()), |_| Ok(json!({"a": 1})));
        let response = run(&bare, json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_docs"}}));
        assert_eq!(response["result"]["content"][0]["text"], "{\"a\":1}");
        let big = FakeBackend::new(Some(sample_catalogue()), |_| Ok(json!("x".repeat(300_000))));
        let response = run(&big, json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_docs"}}));
        assert!(response.to_string().len() < 210_000);
        assert!(response["result"]["content"][0]["text"].as_str().unwrap().contains("cut at 200 KB"));
    }

    #[test]
    fn writes_are_rate_limited_but_reads_are_not() {
        let backend = echo();
        let write = json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"set_wave"}});
        for _ in 0..limits::WRITES_PER_MINUTE {
            assert_eq!(run(&backend, write.clone())["result"]["isError"], Value::Null);
        }
        let refused = run(&backend, write);
        assert_eq!(refused["result"]["isError"], true);
        let text: Value = serde_json::from_str(refused["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
        assert_eq!(text["error"], "rate_limited");
        assert!(text["retry_after_s"].as_u64().unwrap() >= 1);
        let read = run(&backend, json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_docs"}}));
        assert_eq!(read["result"]["isError"], Value::Null);
    }

    #[test]
    fn resources_list_and_templates_are_split_and_reads_check_the_uri() {
        let backend = FakeBackend::new(Some(sample_catalogue()), |r| Ok(json!(format!("body of {}", r.name))));
        let list = run(&backend, json!({"jsonrpc":"2.0","id":1,"method":"resources/list"}));
        assert_eq!(list["result"]["resources"].as_array().unwrap().len(), 1);
        let templates = run(&backend, json!({"jsonrpc":"2.0","id":2,"method":"resources/templates/list"}));
        assert_eq!(templates["result"]["resourceTemplates"][0]["uriTemplate"], "waveformer://doc/{doc_id}");
        let read = run(&backend, json!({"jsonrpc":"2.0","id":3,"method":"resources/read","params":{"uri":"waveformer://guide/overview"}}));
        assert_eq!(read["result"]["contents"][0]["text"], "body of waveformer://guide/overview");
        assert_eq!(read["result"]["contents"][0]["mimeType"], "text/markdown");
        let doc = run(&backend, json!({"jsonrpc":"2.0","id":4,"method":"resources/read","params":{"uri":"waveformer://doc/abc"}}));
        assert_eq!(doc["result"]["contents"][0]["text"], "body of waveformer://doc/abc");
        let calls = backend.calls.lock().unwrap().len();
        let unknown = run(&backend, json!({"jsonrpc":"2.0","id":5,"method":"resources/read","params":{"uri":"waveformer://nope"}}));
        assert_eq!(unknown["error"]["code"], -32002);
        assert_eq!(backend.calls.lock().unwrap().len(), calls);
    }

    #[test]
    fn prompts_list_and_get() {
        let backend = FakeBackend::new(Some(sample_catalogue()), |r| Ok(json!(format!("explain {}", r.args["topic"]))));
        assert_eq!(run(&backend, json!({"jsonrpc":"2.0","id":1,"method":"prompts/list"}))["result"]["prompts"][0]["name"], "explain");
        let got = run(&backend, json!({"jsonrpc":"2.0","id":2,"method":"prompts/get","params":{"name":"explain","arguments":{"topic":"clk"}}}));
        assert_eq!(got["result"]["messages"][0]["content"]["text"], "explain \"clk\"");
        assert_eq!(run(&backend, json!({"jsonrpc":"2.0","id":3,"method":"prompts/get","params":{"name":"nope"}}))["error"]["code"], -32602);
    }

    #[test]
    fn bad_json_unknown_methods_and_batches() {
        let backend = echo();
        let bad = handle("{", &backend, "v");
        assert!(matches!(&bad, Outcome::Json(t) if t.contains("-32700")));
        assert_eq!(run(&backend, json!({"jsonrpc":"2.0","id":1,"method":"nope"}))["error"]["code"], -32601);
        assert_eq!(run(&backend, json!(5))["error"]["code"], -32600);
        let batch = run(&backend, json!([{"jsonrpc":"2.0","id":1,"method":"ping"},{"jsonrpc":"2.0","method":"notifications/x"},{"jsonrpc":"2.0","id":2,"method":"ping"}]));
        assert_eq!(batch.as_array().unwrap().len(), 2);
        assert_eq!(run(&backend, json!([]))["error"]["code"], -32600);
    }

    #[test]
    fn catalogue_rejects_malformed_registrations() {
        assert!(Catalogue::from_value(&json!({"tools": [{"description": "no name"}]})).is_err());
        assert!(Catalogue::from_value(&json!({"tools": "x"})).is_err());
        assert!(Catalogue::from_value(&json!({})).is_ok());
    }

    #[test]
    fn camel_to_snake_only_when_the_schema_asks_for_it() {
        let props: HashSet<String> = ["doc_id".to_string(), "fooBar".to_string()].into_iter().collect();
        assert_eq!(normalize_args(json!({"docId": 1, "fooBar": 2, "zed": 3}), &props), json!({"doc_id": 1, "fooBar": 2, "zed": 3}));
        assert_eq!(snake_case("signalNameX"), "signal_name_x");
    }
}
