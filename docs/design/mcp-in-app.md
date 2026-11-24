# Built-in MCP server (design contract)

Waveformer runs an MCP server inside the desktop app, so an AI assistant can do everything a user can
do in the app on the live documents, with no Node install and no extra process. The standalone Node
server in `mcp/` stays for file-only use without the app.

This follows the design IWAE ships (see `C:\Workspace\iwae\src-tauri\src\mcp\` and `src\app\mcp\`).

## Shape

- **Rust (`src-tauri/src/mcp/`)** owns the transport and protocol: Streamable HTTP, simple form
  (JSON-RPC 2.0 over `POST /mcp`, JSON responses, no SSE), bound to `127.0.0.1` only.
  It handles `initialize`, `ping`, `notifications/*`, `tools/list`, `tools/call`, `resources/list`,
  `resources/read`, `prompts/list`, `prompts/get`. Protocol versions: 2025-06-18, 2025-03-26, 2024-11-05.
- **Webview (`src/app/mcp/`)** owns every tool, resource and prompt. Rust has no tool table of its own:
  the main window registers its catalogue at startup, and Rust serves `tools/list` from it.
  This keeps one source of truth (TypeScript, reusing `src/core` and the logic in `mcp/ops.ts`).

## Rust ⇄ webview bridge

Commands (Rust, `#[tauri::command]`, main window only):

| command | args | meaning |
|---|---|---|
| `mcp_register` | `{ catalogue: { tools: ToolDef[], resources: ResourceDef[], prompts: PromptDef[], instructions: string } }` | The webview announces what it serves. Called on startup and after HMR. Replaces the previous catalogue. |
| `mcp_reply` | `{ requestId: string, ok: boolean, result?: unknown, error?: string }` | Answer to one request. |
| `mcp_status` | — | `{ enabled, running, port, token, error?: string, clients: number }` |
| `mcp_set_enabled` | `{ enabled: boolean }` | Start or stop the server; persisted. |
| `mcp_set_port` | `{ port: number }` | 1024–65535; restarts if running; persisted. |
| `mcp_regenerate_token` | — | New token, restarts so the old token dies at once; persisted. |
| `mcp_allow_path` | `{ path: string }` | Adds one file to the fs scope (used before the webview opens/saves a path an AI named). |

Event (Rust → main window): `mcp-request` with payload
`{ requestId: string, kind: 'tool' | 'resource' | 'prompt', name: string, args: object }`.
Rust waits for `mcp_reply` with a timeout (30 s default; the catalogue may give a per-tool
`timeoutMs`, e.g. 120 s for VCD import). Unknown names fail fast with a clear error. Writes
(tool `class: 'W'` or `'D'`) are serialized; reads (`'R'`) may run in parallel.

Event (Rust → main window): `mcp-activity` `{ phase: 'begin' | 'end', name: string, class: string }`
for the activity pill.

`ToolDef = { name, title?, description, inputSchema (JSON Schema object), class: 'R'|'W'|'D'|'Ui', timeoutMs? }`.
Tool results use MCP content: `{ content: [{type:'text',text}|{type:'image',data,mimeType}], isError?, structuredContent? }`.
The webview returns this object as `result`; Rust passes it through.

## Security (same as IWAE)

- Off by default. Settings toggle "외부 AI 연결" / "Connect external AI".
- Default port **47831** (IWAE uses 47821; both apps can run together). No auto-fallback; a busy
  port is reported in settings.
- Token: 32 random bytes as 64 hex, in the app config dir (`mcp.json`: `{enabled, port, token}`),
  never in documents. Short or missing tokens are regenerated on load.
- Request checks in this order: path `/mcp` (404) → `Host` is `127.0.0.1:<port>` or
  `localhost:<port>` (403) → any `Origin` header other than absent is 403 → `Authorization: Bearer`
  compared in constant time (401) → `POST` only (405) → body ≤ 1 MiB (413). Socket read timeout
  15 s; never allocate from `Content-Length` before checking it; at most 32 requests in flight (503).
- Bodies that are not valid UTF-8 are decoded as CP949 (PowerShell 5.1).
- No CSP or capability widening: the server is native and the webview never fetches the port.
- Limits: response ≤ 200 KB (truncate with a hint), 120 writes/min (rate limited with
  `retry_after_s`), batch ≤ 500 ops.

## Live documents

- Tools act on the app's open tabs, not on files. Every tab has a stable `doc_id`; omitting it means
  the active tab. File paths are only for `open_file`, `save`/`save_as`, export and VCD.
- Every write tool is one undo step in that tab's history, labelled "AI: <tool>". `ai_changes` lists
  recent AI changes; `ai_undo` reverts the latest AI changes the user has not edited since.
- Deleting a whole tab with unsaved changes or overwriting a file needs `confirm: true`.
- Visible: an activity pill ("AI is reading…" / "AI is editing <doc> (n changes)") that lingers 3 s
  and opens the AI change list; `show` tools can select rows/cycles and scroll them into view.

## Teaching

`SERVER_INSTRUCTIONS` (< 2,500 chars), a `waveformer_guide` tool with topics, resources
(`waveformer://guide/overview`, `…/wave-strings`, `…/workflow`, `waveformer://state`,
`waveformer://doc/{doc_id}`), and prompts (draw from a protocol description, explain a diagram,
VCD to diagram). Reuse and extend `mcp/guide.ts`.

## Registering

Settings shows, with copy buttons:
- Claude Code: `claude mcp add --transport http waveformer http://127.0.0.1:<port>/mcp --header "Authorization: Bearer <token>"`
- A JSON snippet for clients configured by file (Claude Desktop via `mcp-remote`, Cursor `url`+`headers`).
- `waveformer.exe --mcp` (stdio relay): reads JSON-RPC lines on stdin, forwards each to the running
  app's endpoint with the stored token, writes responses to stdout; exits with a clear stderr message
  if the server is off or the app is not running. For stdio-only clients. Must not start the GUI or
  print anything else to stdout.

## Rust side: details the contract left open

- **Events and replies.** `mcp-request` payload is exactly `{ requestId, kind, name, args }`; for
  `kind: 'resource'` the `name` is the URI and `args` is `{ uri }`; for `'prompt'` the `name` is the prompt
  name and `args` the prompt arguments. `mcp-activity` is `{ phase, name, class }` for every request
  (tools, resources, prompts), emitted just before the request is sent and again after the reply or timeout.
- **Reply shapes accepted.** Tool: a full MCP result `{content, isError?, structuredContent?}` passes
  through; a bare string or JSON value is wrapped as text. Resource: `{contents: [...]}` passes through; a
  string becomes one text content (mime type from the catalogue entry); other JSON becomes pretty JSON.
  Prompt: `{messages: [...]}` passes through; a string becomes one user message. `mcp_reply` with
  `ok: false` becomes a tool result with `isError: true` (tools) or a JSON-RPC error `-32603` (resources, prompts).
- **Catalogue.** Resources that carry `uriTemplate` (or an optional `resourceTemplates` array) are served by
  `resources/templates/list`; a read is accepted when the URI equals a resource or starts with a template's
  fixed prefix. `class` and `timeoutMs` are stripped from `tools/list`; `class: 'R'` adds
  `annotations.readOnlyHint`. A tool's `class` defaults to `W` when omitted; `timeoutMs` is capped at 10 min.
- **Args.** Top-level keys the tool's `inputSchema.properties` does not list are renamed camelCase ->
  snake_case when the snake_case name is listed. Nothing else is rewritten.
- **Starting.** Before `mcp_register`, `tools/list`, `resources/list` and `prompts/list` are empty and
  `tools/call` returns `isError: true` "Waveformer is still starting, retry in a moment."
- **Rate limit.** Only `W` and `D` tools count; a refused call returns `isError: true` with the JSON text
  `{"error":"rate_limited","message":...,"retry_after_s":n}`.
- **Truncation.** A tool result over 200 KB is reduced to one text part cut on a character boundary with a
  hint; images and `structuredContent` are dropped from such a result.
- **Status.** `clients` is the number of `initialize` handshakes in the last ten minutes (the transport is
  stateless). When enabling or restarting fails, the command still succeeds and `error` carries the reason.
- **JSON-RPC batches** (arrays) are accepted. Commands reject any caller whose window label is not `main`.

## View mode and VCD tabs

- A VCD opens as a normal tab (`vcd_open`, `open_file` with a .vcd path). VCD tabs are not documents: `list_tabs` and `docs()` leave them out, the `vcd_*` tools act on the VCD tab that was in front last, and `get_state` reports `screen: "vcd"` while one is in front.
- `set_view_mode {on, doc_id?}` (class Ui) turns the read-only lock on or off for a diagram tab. `get_state` and `list_tabs` show `view_mode` per document. Every write path (`commit`, `undo`, `redo`, `import_wavedrom` into a tab, `ai_undo`) refuses a tab in view mode with a message that names the tab and the way out; reads, renders and exports keep working.
