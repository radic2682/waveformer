//! Waveformer's built-in MCP server (design: `docs/design/mcp-in-app.md`).
//!
//! Rust owns the transport and protocol; the webview owns every tool, resource and prompt and
//! registers its catalogue at startup.
//!
//! - [`http`]: per-request checks. [`server`]: the 127.0.0.1 listener. [`rpc`]: JSON-RPC.
//! - [`bridge`]: Rust <-> webview requests. [`limits`]: write rate limit, 200 KB cap.
//! - [`config`]: `mcp.json`. [`commands`]: the `mcp_*` Tauri commands. [`relay`]: `--mcp` stdio.

pub mod bridge;
pub mod commands;
pub mod config;
pub mod http;
pub mod limits;
pub mod relay;
pub mod rpc;
pub mod server;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::Serialize;

use bridge::Bridge;
use config::Config;
use server::ServerHandle;

/// What `mcp_status` returns (and every `mcp_set_*` command after it).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub enabled: bool,
    pub running: bool,
    pub port: u16,
    pub token: String,
    /// Why the server is not running although it is enabled (for example a busy port).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// `initialize` handshakes in the last ten minutes.
    pub clients: usize,
    /// This executable, for the `--mcp` stdio command shown in settings.
    pub exe: String,
}

struct Inner {
    config: Config,
    handle: Option<ServerHandle>,
    error: Option<String>,
}

/// Managed Tauri state: the persisted settings, the running server and the bridge.
pub struct McpState {
    pub bridge: Arc<Bridge>,
    dir: PathBuf,
    inner: Mutex<Inner>,
}

impl McpState {
    /// Loads (or creates) `mcp.json` in `dir`. Nothing is started yet.
    pub fn new(dir: PathBuf) -> Self {
        let config = config::load(&dir);
        Self { bridge: Arc::new(Bridge::default()), dir, inner: Mutex::new(Inner { config, handle: None, error: None }) }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// (Re)starts the server when enabled, stops it otherwise. A failure is kept as `error`.
    fn apply(&self, inner: &mut Inner) {
        let restarting = inner.handle.take().map(server::ServerHandle::stop).is_some();
        inner.error = None;
        if !inner.config.enabled {
            return;
        }
        // tiny_http's accept thread releases the listening socket a moment after `stop` returns, so
        // right after a stop the same port can still look busy. Retry briefly in that case only.
        let attempts = if restarting { 30 } else { 1 };
        for attempt in 1..=attempts {
            match server::start(inner.config.port, inner.config.token.clone(), self.bridge.clone(), env!("CARGO_PKG_VERSION").to_string()) {
                Ok(handle) => {
                    inner.handle = Some(handle);
                    return;
                }
                Err(message) if attempt == attempts => inner.error = Some(message),
                Err(_) => std::thread::sleep(std::time::Duration::from_millis(100)),
            }
        }
    }

    fn status_of(&self, inner: &Inner) -> Status {
        Status {
            enabled: inner.config.enabled,
            running: inner.handle.is_some(),
            port: inner.config.port,
            token: inner.config.token.clone(),
            error: inner.error.clone(),
            clients: self.bridge.clients(),
            exe: std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_else(|_| "waveformer.exe".into()),
        }
    }

    /// Called once at app setup.
    pub fn start_if_enabled(&self) {
        let mut inner = self.lock();
        self.apply(&mut inner);
    }

    pub fn status(&self) -> Status {
        let inner = self.lock();
        self.status_of(&inner)
    }

    pub fn set_enabled(&self, enabled: bool) -> Result<Status, String> {
        let mut inner = self.lock();
        inner.config.enabled = enabled;
        config::save(&self.dir, &inner.config)?;
        self.apply(&mut inner);
        Ok(self.status_of(&inner))
    }

    pub fn set_port(&self, port: u32) -> Result<Status, String> {
        if !(config::MIN_PORT..=65535).contains(&port) {
            return Err(format!("The port must be between {} and 65535.", config::MIN_PORT));
        }
        let mut inner = self.lock();
        inner.config.port = port as u16;
        config::save(&self.dir, &inner.config)?;
        self.apply(&mut inner);
        Ok(self.status_of(&inner))
    }

    /// New token; the server restarts so the old one stops working at once.
    pub fn regenerate_token(&self) -> Result<Status, String> {
        let mut inner = self.lock();
        inner.config.token = config::new_token();
        config::save(&self.dir, &inner.config)?;
        self.apply(&mut inner);
        Ok(self.status_of(&inner))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpStream;

    fn ping(port: u16, token: &str) -> u16 {
        let body = r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#;
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(stream, "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAuthorization: Bearer {token}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        response.split_whitespace().nth(1).unwrap().parse().unwrap()
    }

    fn free_port() -> u16 {
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.local_addr().unwrap().port()
    }

    #[test]
    fn enabling_starts_the_server_disabling_stops_it_and_regenerating_kills_the_old_token() {
        let dir = config::temp_dir("state");
        let state = McpState::new(dir.clone());
        assert!(!state.status().enabled && !state.status().running);
        let port = loop {
            let p = free_port();
            if p >= 1024 { break p; }
        };
        state.set_port(u32::from(port)).unwrap();
        let on = state.set_enabled(true).unwrap();
        assert!(on.running, "{:?}", on.error);
        assert_eq!(ping(port, &on.token), 200);

        let regenerated = state.regenerate_token().unwrap();
        assert_ne!(regenerated.token, on.token);
        assert_eq!(ping(port, &on.token), 401, "the old token must die at once");
        assert_eq!(ping(port, &regenerated.token), 200);

        // The file on disk matches, so a restart (and the stdio relay) sees the same values.
        let saved = config::read(&dir).unwrap();
        assert!(saved.enabled);
        assert_eq!((saved.port, saved.token.as_str()), (port, regenerated.token.as_str()));

        let off = state.set_enabled(false).unwrap();
        assert!(!off.running);
        // The listening socket closes a moment after `stop` returns (see `apply`).
        let closed = (0..50).any(|_| {
            let refused = TcpStream::connect(("127.0.0.1", port)).is_err();
            if !refused {
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            refused
        });
        assert!(closed, "the port is still open after disabling");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn ports_outside_the_range_are_refused_and_a_busy_port_is_reported_in_the_status() {
        let dir = config::temp_dir("busy");
        let state = McpState::new(dir.clone());
        assert!(state.set_port(80).is_err());
        assert!(state.set_port(70_000).is_err());
        let blocker = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = u32::from(blocker.local_addr().unwrap().port());
        if port >= config::MIN_PORT {
            state.set_port(port).unwrap();
            let status = state.set_enabled(true).unwrap();
            assert!(status.enabled && !status.running);
            assert!(status.error.unwrap().contains("Couldn't open port"));
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn status_serializes_with_camel_case_and_omits_a_missing_error() {
        let status = Status { enabled: true, running: false, port: 47831, token: "t".into(), error: None, clients: 0, exe: "waveformer.exe".into() };
        assert_eq!(serde_json::to_value(&status).unwrap(), serde_json::json!({"enabled": true, "running": false, "port": 47831, "token": "t", "clients": 0, "exe": "waveformer.exe"}));
    }
}
