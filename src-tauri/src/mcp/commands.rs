//! The `mcp_*` Tauri commands. All of them accept calls from the `main` window only.
//!
//! No capability entry is needed: app commands registered in `invoke_handler` are allowed by
//! default (the capability file only governs plugin and core permissions), the same as
//! `take_launch_files`.

use serde_json::Value;
use tauri::{AppHandle, State, WebviewWindow};

use super::rpc::Catalogue;
use super::{McpState, Status};

/// Sends events to the `main` window only (other windows never see MCP traffic).
struct MainWindowSink(AppHandle);

impl super::bridge::Sink for MainWindowSink {
    fn emit(&self, event: &str, payload: Value) -> Result<(), String> {
        use tauri::Emitter;
        self.0.emit_to("main", event, payload).map_err(|e| e.to_string())
    }
}

/// App setup: creates the MCP state (reading or creating `mcp.json`), wires the event sink and
/// starts the server when it is enabled.
pub fn init(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    use tauri::Manager;
    let dir = app.path().app_config_dir()?;
    let state = McpState::new(dir);
    state.bridge.set_sink(std::sync::Arc::new(MainWindowSink(app.handle().clone())));
    state.start_if_enabled();
    app.manage(state);
    Ok(())
}

fn require_main(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("Only the main window may use the MCP commands.".into())
    }
}

/// The webview announces what it serves; replaces the previous catalogue.
#[tauri::command]
pub fn mcp_register(window: WebviewWindow, state: State<'_, McpState>, catalogue: Value) -> Result<(), String> {
    require_main(&window)?;
    state.bridge.register(Catalogue::from_value(&catalogue)?);
    Ok(())
}

/// The webview's answer to one `mcp-request`.
#[tauri::command]
pub fn mcp_reply(
    window: WebviewWindow,
    state: State<'_, McpState>,
    request_id: String,
    ok: bool,
    result: Option<Value>,
    error: Option<String>,
) -> Result<(), String> {
    require_main(&window)?;
    state.bridge.reply(&request_id, ok, result, error);
    Ok(())
}

#[tauri::command]
pub fn mcp_status(window: WebviewWindow, state: State<'_, McpState>) -> Result<Status, String> {
    require_main(&window)?;
    Ok(state.status())
}

#[tauri::command]
pub fn mcp_set_enabled(window: WebviewWindow, state: State<'_, McpState>, enabled: bool) -> Result<Status, String> {
    require_main(&window)?;
    state.set_enabled(enabled)
}

#[tauri::command]
pub fn mcp_set_port(window: WebviewWindow, state: State<'_, McpState>, port: u32) -> Result<Status, String> {
    require_main(&window)?;
    state.set_port(port)
}

#[tauri::command]
pub fn mcp_regenerate_token(window: WebviewWindow, state: State<'_, McpState>) -> Result<Status, String> {
    require_main(&window)?;
    state.regenerate_token()
}

/// Adds exactly one file to the fs scope, so the webview can open or save a path an AI named
/// (the file plugin refuses paths outside its scope).
#[tauri::command]
pub fn mcp_allow_path(window: WebviewWindow, app: AppHandle, path: String) -> Result<(), String> {
    require_main(&window)?;
    let path = checked_path(&path)?;
    use tauri_plugin_fs::FsExt;
    app.fs_scope().allow_file(&path).map_err(|e| e.to_string())
}

/// An absolute path without `..` pieces; anything else could widen what the scope means.
fn checked_path(path: &str) -> Result<std::path::PathBuf, String> {
    let path = std::path::PathBuf::from(path.trim());
    if !path.is_absolute() {
        return Err("The path must be absolute.".into());
    }
    if path.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
        return Err("The path must not contain '..'.".into());
    }
    if path.file_name().is_none() {
        return Err("The path must name a file.".into());
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::checked_path;

    #[test]
    fn only_absolute_file_paths_without_parent_steps_are_allowed() {
        let abs = if cfg!(windows) { r"C:\data\a.wavejson" } else { "/data/a.wavejson" };
        assert!(checked_path(abs).is_ok());
        assert!(checked_path("a.wavejson").is_err());
        assert!(checked_path("").is_err());
        let up = if cfg!(windows) { r"C:\data\..\x.json" } else { "/data/../x.json" };
        assert!(checked_path(up).is_err());
        let root = if cfg!(windows) { r"C:\" } else { "/" };
        assert!(checked_path(root).is_err());
    }
}
