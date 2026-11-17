//! The Rust <-> webview bridge. A request becomes an `mcp-request` event on the main window; the
//! calling (HTTP worker) thread then waits on a channel until the webview answers through the
//! `mcp_reply` command or the per-tool timeout expires.
//!
//! - Writes and deletes (class `W`/`D`) go to the webview one at a time (mutex); reads and the
//!   rest run side by side.
//! - Every request is bracketed by `mcp-activity` begin/end events for the activity pill.

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::limits::WriteLimiter;
use super::rpc::{Backend, BridgeRequest, Catalogue};

type Reply = Result<Value, String>;

/// Where events go. The app implements this with `emit_to("main", ...)`; tests record them.
pub trait Sink: Send + Sync {
    fn emit(&self, event: &str, payload: Value) -> Result<(), String>;
}

/// A handshake counts as a live client for this long.
const CLIENT_WINDOW: Duration = Duration::from_secs(600);

#[derive(Default)]
pub struct Bridge {
    sink: RwLock<Option<Arc<dyn Sink>>>,
    catalogue: RwLock<Option<Arc<Catalogue>>>,
    pending: Mutex<HashMap<String, Sender<Reply>>>,
    write_lock: Mutex<()>,
    limiter: WriteLimiter,
    handshakes: Mutex<VecDeque<Instant>>,
    next_id: AtomicU64,
}

impl Bridge {
    pub fn set_sink(&self, sink: Arc<dyn Sink>) {
        *self.sink.write().unwrap_or_else(|p| p.into_inner()) = Some(sink);
    }

    /// Replaces the registered catalogue (the webview calls this at startup and after HMR).
    pub fn register(&self, catalogue: Catalogue) {
        *self.catalogue.write().unwrap_or_else(|p| p.into_inner()) = Some(Arc::new(catalogue));
    }

    /// Number of `initialize` handshakes in the last ten minutes: a cheap stand-in for "how many
    /// clients are connected", since the transport is stateless.
    pub fn clients(&self) -> usize {
        let mut list = self.handshakes.lock().unwrap_or_else(|p| p.into_inner());
        let now = Instant::now();
        while list.front().is_some_and(|at| now.saturating_duration_since(*at) > CLIENT_WINDOW) {
            list.pop_front();
        }
        list.len()
    }

    /// The webview's answer. A reply nobody waits for any more (timed out) is dropped.
    pub fn reply(&self, request_id: &str, ok: bool, result: Option<Value>, error: Option<String>) {
        let sender = self.pending.lock().unwrap_or_else(|p| p.into_inner()).remove(request_id);
        if let Some(sender) = sender {
            let reply = if ok {
                Ok(result.unwrap_or(Value::Null))
            } else {
                Err(error.unwrap_or_else(|| "The tool failed in Waveformer.".into()))
            };
            let _ = sender.send(reply);
        }
    }

    fn forget(&self, request_id: &str) {
        self.pending.lock().unwrap_or_else(|p| p.into_inner()).remove(request_id);
    }

    fn activity(&self, sink: &Arc<dyn Sink>, phase: &str, request: &BridgeRequest) {
        let _ = sink.emit("mcp-activity", json!({"phase": phase, "name": request.name, "class": request.class}));
    }
}

impl Backend for Bridge {
    fn catalogue(&self) -> Option<Arc<Catalogue>> {
        self.catalogue.read().unwrap_or_else(|p| p.into_inner()).clone()
    }

    fn call(&self, request: BridgeRequest) -> Result<Value, String> {
        let Some(sink) = self.sink.read().unwrap_or_else(|p| p.into_inner()).clone() else {
            return Err("Waveformer is still starting, retry in a moment.".into());
        };
        // Writes one at a time: the previous write must finish before the next one reaches the webview.
        let _guard = matches!(request.class.as_str(), "W" | "D")
            .then(|| self.write_lock.lock().unwrap_or_else(|p| p.into_inner()));
        let request_id = format!("mcp-{}", self.next_id.fetch_add(1, Ordering::Relaxed) + 1);
        let (sender, receiver) = mpsc::channel();
        self.pending.lock().unwrap_or_else(|p| p.into_inner()).insert(request_id.clone(), sender);
        self.activity(&sink, "begin", &request);
        let sent = sink.emit(
            "mcp-request",
            json!({"requestId": request_id, "kind": request.kind, "name": request.name, "args": request.args}),
        );
        let outcome = match sent {
            Err(e) => Err(format!("Couldn't reach the Waveformer window: {e}")),
            Ok(()) => receiver.recv_timeout(request.timeout).unwrap_or_else(|_| {
                Err(format!(
                    "Waveformer did not answer '{}' within {} s. Make sure the app is open and not blocked by a dialog.",
                    request.name,
                    request.timeout.as_secs()
                ))
            }),
        };
        self.forget(&request_id);
        self.activity(&sink, "end", &request);
        outcome
    }

    fn take_write(&self) -> Result<(), u64> {
        self.limiter.take(Instant::now())
    }

    fn note_initialize(&self) {
        self.handshakes.lock().unwrap_or_else(|p| p.into_inner()).push_back(Instant::now());
    }
}

#[cfg(test)]
pub(crate) mod testing {
    use super::*;

    /// Records events; optionally answers `mcp-request` itself through the bridge.
    type RequestHandler = Box<dyn Fn(&Value) + Send + Sync>;

    #[derive(Default)]
    pub struct RecordingSink {
        pub events: Mutex<Vec<(String, Value)>>,
        pub on_request: Mutex<Option<RequestHandler>>,
    }

    impl Sink for RecordingSink {
        fn emit(&self, event: &str, payload: Value) -> Result<(), String> {
            self.events.lock().unwrap().push((event.to_string(), payload.clone()));
            if event == "mcp-request" {
                if let Some(handler) = self.on_request.lock().unwrap().as_ref() {
                    handler(&payload);
                }
            }
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::testing::*;
    use super::*;
    use crate::mcp::rpc::Kind;

    fn request(class: &str, timeout_ms: u64) -> BridgeRequest {
        BridgeRequest { kind: Kind::Tool, name: "t".into(), args: json!({"a": 1}), class: class.into(), timeout: Duration::from_millis(timeout_ms) }
    }

    fn wired() -> (Arc<Bridge>, Arc<RecordingSink>) {
        let bridge = Arc::new(Bridge::default());
        let sink = Arc::new(RecordingSink::default());
        bridge.set_sink(sink.clone());
        (bridge, sink)
    }

    #[test]
    fn without_a_window_calls_say_the_app_is_starting() {
        let bridge = Bridge::default();
        assert!(bridge.call(request("R", 100)).unwrap_err().contains("still starting"));
        assert!(bridge.catalogue().is_none());
    }

    #[test]
    fn a_reply_wakes_the_waiting_call_and_the_payload_has_the_contract_field_names() {
        let (bridge, sink) = wired();
        let replier = bridge.clone();
        *sink.on_request.lock().unwrap() = Some(Box::new(move |payload| {
            let id = payload["requestId"].as_str().unwrap().to_string();
            let replier = replier.clone();
            std::thread::spawn(move || replier.reply(&id, true, Some(json!({"done": true})), None));
        }));
        assert_eq!(bridge.call(request("W", 2000)).unwrap(), json!({"done": true}));
        let events = sink.events.lock().unwrap();
        let names: Vec<&str> = events.iter().map(|(n, _)| n.as_str()).collect();
        assert_eq!(names, ["mcp-activity", "mcp-request", "mcp-activity"]);
        assert_eq!(events[0].1, json!({"phase": "begin", "name": "t", "class": "W"}));
        assert_eq!(events[2].1["phase"], "end");
        let payload = &events[1].1;
        assert_eq!(payload["kind"], "tool");
        assert_eq!(payload["name"], "t");
        assert_eq!(payload["args"], json!({"a": 1}));
        assert!(payload["requestId"].is_string());
        assert!(bridge.pending.lock().unwrap().is_empty());
    }

    #[test]
    fn a_failed_reply_carries_the_error_message() {
        let (bridge, sink) = wired();
        let replier = bridge.clone();
        *sink.on_request.lock().unwrap() = Some(Box::new(move |payload| {
            replier.reply(payload["requestId"].as_str().unwrap(), false, None, Some("no such doc".into()));
        }));
        assert_eq!(bridge.call(request("R", 2000)).unwrap_err(), "no such doc");
    }

    #[test]
    fn silence_times_out_with_a_clear_error_and_late_replies_are_ignored() {
        let (bridge, sink) = wired();
        let err = bridge.call(request("R", 50)).unwrap_err();
        assert!(err.contains("did not answer"), "{err}");
        assert!(bridge.pending.lock().unwrap().is_empty());
        let id = sink.events.lock().unwrap().iter().find(|(n, _)| n == "mcp-request").unwrap().1["requestId"].as_str().unwrap().to_string();
        bridge.reply(&id, true, None, None);
        bridge.reply("mcp-nonexistent", true, None, None);
        // The end event still fires after a timeout so the pill does not stick.
        assert_eq!(sink.events.lock().unwrap().last().unwrap().1["phase"], "end");
    }

    #[test]
    fn writes_are_serialized_and_reads_run_in_parallel() {
        let (bridge, sink) = wired();
        // Nobody replies, so each call holds its slot for its whole timeout.
        let start = Instant::now();
        let handles: Vec<_> = (0..3).map(|_| { let b = bridge.clone(); std::thread::spawn(move || b.call(request("W", 150))) }).collect();
        for h in handles { let _ = h.join(); }
        assert!(start.elapsed() >= Duration::from_millis(450), "writes overlapped: {:?}", start.elapsed());
        let start = Instant::now();
        let handles: Vec<_> = (0..3).map(|_| { let b = bridge.clone(); std::thread::spawn(move || b.call(request("R", 150))) }).collect();
        for h in handles { let _ = h.join(); }
        assert!(start.elapsed() < Duration::from_millis(400), "reads were serialized: {:?}", start.elapsed());
        drop(sink);
    }

    #[test]
    fn ids_are_unique_and_clients_count_recent_handshakes() {
        let (bridge, sink) = wired();
        let _ = bridge.call(request("R", 10));
        let _ = bridge.call(request("R", 10));
        let ids: Vec<String> = sink.events.lock().unwrap().iter().filter(|(n, _)| n == "mcp-request").map(|(_, p)| p["requestId"].as_str().unwrap().to_string()).collect();
        assert_eq!(ids.len(), 2);
        assert_ne!(ids[0], ids[1]);
        assert_eq!(bridge.clients(), 0);
        bridge.note_initialize();
        assert_eq!(bridge.clients(), 1);
    }
}
