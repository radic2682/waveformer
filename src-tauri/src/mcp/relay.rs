//! `waveformer.exe --mcp`: a stdio relay for MCP clients that only speak stdio.
//!
//! It never starts the GUI. Each JSON-RPC line on stdin is POSTed to the running app's endpoint
//! with the stored token; each response is written as one line on stdout. Nothing else is ever
//! written to stdout (the client parses it); diagnostics go to stderr. Notifications (the server
//! answers 202) produce no output. The config is re-read for every line, so a regenerated token or
//! a changed port is picked up without restarting the client.

use std::io::{BufRead, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::time::Duration;

use serde_json::{json, Value};

use super::config;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
/// Longer than the longest per-tool timeout the app allows, so the app answers (with its own error) first.
const READ_TIMEOUT: Duration = Duration::from_secs(660);

const MSG_NOT_STARTED: &str = "Waveformer has no MCP settings yet. Start Waveformer once and turn on Settings -> Connect external AI.";
const MSG_OFF: &str = "Waveformer's MCP server is off. Turn on Settings -> Connect external AI in Waveformer, then restart this client.";
const MSG_NOT_RUNNING: &str = "Waveformer is not running (nothing is listening on its MCP port). Start Waveformer and try again.";

/// Why a request could not be forwarded.
#[derive(Debug)]
enum RelayError {
    /// Waveformer is not reachable; the message tells the user what to do.
    Unavailable(String),
    Http(u16, String),
}

fn post(config: &config::Config, body: &str) -> Result<(u16, String), RelayError> {
    let addr = SocketAddr::from(([127, 0, 0, 1], config.port));
    let mut stream = TcpStream::connect_timeout(&addr, CONNECT_TIMEOUT).map_err(|e| {
        if e.kind() == std::io::ErrorKind::ConnectionRefused || e.kind() == std::io::ErrorKind::TimedOut {
            RelayError::Unavailable(MSG_NOT_RUNNING.into())
        } else {
            RelayError::Unavailable(format!("Couldn't reach Waveformer on port {}: {e}", config.port))
        }
    })?;
    let io = |e: std::io::Error| RelayError::Unavailable(format!("Lost the connection to Waveformer: {e}"));
    stream.set_read_timeout(Some(READ_TIMEOUT)).map_err(io)?;
    let request = format!(
        "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nContent-Type: application/json\r\nAuthorization: Bearer {}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        config.port,
        config.token,
        body.len()
    );
    stream.write_all(request.as_bytes()).map_err(io)?;
    stream.write_all(body.as_bytes()).map_err(io)?;
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).map_err(io)?;
    let split = raw.windows(4).position(|w| w == b"\r\n\r\n").ok_or_else(|| RelayError::Unavailable("Waveformer sent an unreadable response.".into()))?;
    let head = String::from_utf8_lossy(&raw[..split]);
    let status: u16 = head.split_whitespace().nth(1).and_then(|s| s.parse().ok()).ok_or_else(|| RelayError::Unavailable("Waveformer sent an unreadable response.".into()))?;
    let text = String::from_utf8_lossy(&raw[split + 4..]).into_owned();
    // The server always sends Content-Length (never chunked), so the body is everything after the head.
    if status == 200 || status == 202 {
        Ok((status, text))
    } else {
        Err(RelayError::Http(status, text))
    }
}

/// A JSON-RPC error for the line's id, so a waiting client is released instead of hanging.
fn error_line(line: &str, message: &str) -> Option<String> {
    let value: Value = serde_json::from_str(line).ok()?;
    // Batches and notifications: no single id to answer.
    let id = value.as_object()?.get("id")?.clone();
    Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32000, "message": message}}).to_string())
}

/// One response on one line (the body is compact JSON already; re-serializing guards against newlines).
fn one_line(body: &str) -> String {
    serde_json::from_str::<Value>(body).map_or_else(|_| body.replace(['\r', '\n'], " "), |v| v.to_string())
}

/// Runs the relay over the given streams; returns the process exit code.
pub fn relay<R: BufRead, W: Write, E: Write>(dir: Option<&Path>, input: R, mut out: W, mut err: E) -> i32 {
    let Some(dir) = dir else {
        let _ = writeln!(err, "waveformer --mcp: couldn't find the app config folder.");
        return 1;
    };
    // Up-front checks: the exit code and message tell the client's user what to fix.
    match config::read(dir) {
        None => {
            let _ = writeln!(err, "waveformer --mcp: {MSG_NOT_STARTED}");
            return 1;
        }
        Some(c) if !c.enabled => {
            let _ = writeln!(err, "waveformer --mcp: {MSG_OFF}");
            return 1;
        }
        Some(c) => {
            if let Err(RelayError::Unavailable(message)) = post(&c, r#"{"jsonrpc":"2.0","id":0,"method":"ping"}"#) {
                let _ = writeln!(err, "waveformer --mcp: {message}");
                return 1;
            }
        }
    }
    for line in input.lines() {
        let Ok(line) = line else { break };
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let result = match config::read(dir) {
            Some(c) if c.enabled => post(&c, line),
            Some(_) => Err(RelayError::Unavailable(MSG_OFF.into())),
            None => Err(RelayError::Unavailable(MSG_NOT_STARTED.into())),
        };
        let reply = match result {
            Ok((202, _)) => None,
            Ok((_, body)) => Some(one_line(&body)),
            Err(RelayError::Unavailable(message)) => {
                let _ = writeln!(err, "waveformer --mcp: {message}");
                error_line(line, &message)
            }
            Err(RelayError::Http(status, body)) => {
                let detail = serde_json::from_str::<Value>(&body).ok().and_then(|v| v["error"].as_str().map(str::to_string)).unwrap_or(body);
                let message = match status {
                    401 => "Waveformer rejected the token. The token changed; restart this client so it is read again.".to_string(),
                    _ => format!("Waveformer answered {status}: {detail}"),
                };
                let _ = writeln!(err, "waveformer --mcp: {message}");
                error_line(line, &message)
            }
        };
        if let Some(reply) = reply {
            if writeln!(out, "{reply}").and_then(|()| out.flush()).is_err() {
                break; // The client closed its end.
            }
        }
    }
    0
}

/// Entry point for `waveformer.exe --mcp`.
pub fn run() -> i32 {
    // On Windows the release exe is a GUI-subsystem binary; when a client launches it with pipes the
    // std handles are inherited and plain reads and writes work.
    let stdin = std::io::stdin();
    let stdout = std::io::stdout();
    let stderr = std::io::stderr();
    relay(config::default_config_dir().as_deref(), stdin.lock(), stdout.lock(), stderr.lock())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::rpc::testing::{sample_catalogue, FakeBackend};
    use crate::mcp::server;
    use std::sync::Arc;

    fn setup(name: &str) -> (std::path::PathBuf, server::ServerHandle, config::Config) {
        let dir = config::temp_dir(name);
        let backend = Arc::new(FakeBackend::new(Some(sample_catalogue()), |r| Ok(json!(format!("ran {}", r.name)))));
        let token = config::new_token();
        let handle = server::start(0, token.clone(), backend, "1.2.3".into()).unwrap();
        let cfg = config::Config { enabled: true, port: handle.port, token };
        config::save(&dir, &cfg).unwrap();
        (dir, handle, cfg)
    }

    fn run_lines(dir: &Path, input: &str) -> (i32, String, String) {
        let (mut out, mut err) = (Vec::new(), Vec::new());
        let code = relay(Some(dir), input.as_bytes(), &mut out, &mut err);
        (code, String::from_utf8(out).unwrap(), String::from_utf8(err).unwrap())
    }

    #[test]
    fn requests_get_one_line_each_and_notifications_get_none() {
        let (dir, _server, _) = setup("relay-ok");
        let input = concat!(
            r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}"#, "\n",
            r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#, "\n",
            "\n",
            r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_docs"}}"#, "\n",
        );
        let (code, out, err) = run_lines(&dir, input);
        assert_eq!(code, 0, "{err}");
        let lines: Vec<&str> = out.lines().collect();
        assert_eq!(lines.len(), 2, "{out}");
        assert_eq!(serde_json::from_str::<Value>(lines[0]).unwrap()["result"]["serverInfo"]["name"], "waveformer");
        assert_eq!(serde_json::from_str::<Value>(lines[1]).unwrap()["result"]["content"][0]["text"], "ran list_docs");
        assert!(err.is_empty(), "{err}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_server_that_is_off_or_missing_exits_with_a_clear_message() {
        let dir = config::temp_dir("relay-missing");
        let (code, out, err) = run_lines(&dir, "{}\n");
        assert_eq!(code, 1);
        assert!(out.is_empty());
        assert!(err.contains("no MCP settings"), "{err}");

        config::save(&dir, &config::Config { enabled: false, port: 47831, token: config::new_token() }).unwrap();
        let (code, out, err) = run_lines(&dir, "{}\n");
        assert_eq!((code, out.as_str()), (1, ""));
        assert!(err.contains("Connect external AI"), "{err}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_app_that_is_not_running_is_reported() {
        let dir = config::temp_dir("relay-down");
        let port = { let l = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap(); l.local_addr().unwrap().port() };
        config::save(&dir, &config::Config { enabled: true, port, token: config::new_token() }).unwrap();
        let (code, out, err) = run_lines(&dir, "{}\n");
        assert_eq!((code, out.as_str()), (1, ""));
        assert!(err.contains("not running"), "{err}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_stale_token_answers_with_an_error_for_that_id_and_a_message_on_stderr() {
        let (dir, _server, mut cfg) = setup("relay-401");
        // Relay starts fine, then the file's token changes under it.
        let input = r#"{"jsonrpc":"2.0","id":5,"method":"ping"}"#;
        cfg.token = config::new_token();
        // The up-front probe already fails with 401 -> treated as Http error and not fatal.
        config::save(&dir, &cfg).unwrap();
        let (code, out, err) = run_lines(&dir, &format!("{input}\n"));
        assert_eq!(code, 0, "{err}");
        let reply: Value = serde_json::from_str(out.trim()).unwrap();
        assert_eq!(reply["id"], 5);
        assert!(reply["error"]["message"].as_str().unwrap().contains("rejected the token"));
        assert!(err.contains("rejected the token"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn error_lines_exist_only_for_single_requests_with_an_id() {
        assert!(error_line(r#"{"jsonrpc":"2.0","id":3,"method":"x"}"#, "m").unwrap().contains("\"id\":3"));
        assert!(error_line(r#"{"jsonrpc":"2.0","method":"notifications/x"}"#, "m").is_none());
        assert!(error_line("[{\"id\":1}]", "m").is_none());
        assert!(error_line("garbage", "m").is_none());
        assert_eq!(one_line("{\"a\":\n1}"), "{\"a\":1}");
    }
}
