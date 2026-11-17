//! The HTTP listener: `127.0.0.1` only, one worker thread per request (at most 32 at once).
//! Every request passes [`http::check_request`] before it touches the JSON-RPC layer.

use std::io::Read;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;

use super::http;
use super::rpc::{self, Backend, Outcome};

/// At most this many requests are handled at once; more get 503 right away.
pub const MAX_IN_FLIGHT: usize = 32;

pub struct ServerHandle {
    server: Arc<tiny_http::Server>,
    thread: Option<JoinHandle<()>>,
    pub port: u16,
}

impl ServerHandle {
    pub fn stop(mut self) {
        self.shutdown();
    }

    fn shutdown(&mut self) {
        self.server.unblock();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

impl Drop for ServerHandle {
    fn drop(&mut self) {
        self.shutdown();
    }
}

fn json_header() -> tiny_http::Header {
    tiny_http::Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).expect("fixed header")
}

/// Request body as text. JSON must be UTF-8, but Windows PowerShell 5.1 sends strings in the system
/// code page (CP949 on Korean Windows); read as UTF-8 that turns Korean into replacement
/// characters. When the bytes are not valid UTF-8, try CP949 once.
pub fn decode_body(body: &[u8]) -> std::borrow::Cow<'_, str> {
    if let Ok(text) = std::str::from_utf8(body) {
        return std::borrow::Cow::Borrowed(text);
    }
    let (text, _, had_errors) = encoding_rs::EUC_KR.decode(body);
    if had_errors {
        String::from_utf8_lossy(body)
    } else {
        text
    }
}

/// Rejections carry `Connection: close` so a connection with an unread body is not reused.
fn respond(request: tiny_http::Request, status: u16, body: String) {
    let mut response = tiny_http::Response::from_string(body).with_status_code(status).with_header(json_header());
    if status >= 400 {
        if let Ok(header) = tiny_http::Header::from_bytes(&b"Connection"[..], &b"close"[..]) {
            response = response.with_header(header);
        }
    }
    let _ = request.respond(response);
}

fn error_body(message: &str) -> String {
    serde_json::json!({ "error": message }).to_string()
}

fn serve_one(mut request: tiny_http::Request, token: &str, backend: &dyn Backend, version: &str, port: u16) {
    let headers: Vec<(String, String)> = request
        .headers()
        .iter()
        .map(|h| (h.field.as_str().to_string(), h.value.as_str().to_string()))
        .collect();
    let method = request.method().as_str().to_uppercase();
    let url = request.url().to_string();
    let declared = request.body_length().unwrap_or(0);
    if let Err(rejection) = http::check_request(&method, &url, &headers, token, declared, port) {
        respond(request, rejection.status, error_body(rejection.reason));
        return;
    }
    // A body with no declared length is still read only up to the limit (+1 to notice overflow).
    let mut body = Vec::new();
    let limit = (http::MAX_BODY_BYTES + 1) as u64;
    if request.as_reader().take(limit).read_to_end(&mut body).is_err() {
        // The body did not arrive in full: a slow or dropped client hit the socket read timeout.
        respond(request, 408, error_body("The request body did not arrive in full."));
        return;
    }
    if body.len() > http::MAX_BODY_BYTES {
        respond(request, 413, error_body("The request is too large."));
        return;
    }
    match rpc::handle(&decode_body(&body), backend, version) {
        Outcome::Json(response) => respond(request, 200, response),
        Outcome::Accepted => {
            let _ = request.respond(tiny_http::Response::empty(202));
        }
    }
}

/// Starts the server. Port 0 lets the OS pick a free port (tests).
pub fn start(port: u16, token: String, backend: Arc<dyn Backend>, version: String) -> Result<ServerHandle, String> {
    let server = tiny_http::Server::http(("127.0.0.1", port))
        .map_err(|err| format!("Couldn't open port {port} (another program may be using it): {err}"))?;
    let bound = server.server_addr().to_ip().map(|addr| addr.port()).unwrap_or(port);
    let server = Arc::new(server);
    let worker = server.clone();
    let thread = std::thread::Builder::new()
        .name("waveformer-mcp".into())
        .spawn(move || {
            let in_flight = Arc::new(AtomicUsize::new(0));
            let token = Arc::new(token);
            let version = Arc::new(version);
            for request in worker.incoming_requests() {
                if in_flight.fetch_add(1, Ordering::SeqCst) >= MAX_IN_FLIGHT {
                    in_flight.fetch_sub(1, Ordering::SeqCst);
                    respond(request, 503, error_body("Too many requests."));
                    continue;
                }
                let (token, version, backend, slot) = (token.clone(), version.clone(), backend.clone(), in_flight.clone());
                let spawned = std::thread::Builder::new().name("waveformer-mcp-req".into()).spawn(move || {
                    serve_one(request, &token, backend.as_ref(), &version, bound);
                    slot.fetch_sub(1, Ordering::SeqCst);
                });
                if spawned.is_err() {
                    // No thread: the request is dropped (the connection closes); give the slot back.
                    in_flight.fetch_sub(1, Ordering::SeqCst);
                }
            }
        })
        .map_err(|err| format!("Couldn't start the MCP server thread: {err}"))?;
    Ok(ServerHandle { server, thread: Some(thread), port: bound })
}

#[cfg(test)]
mod hardening_tests;

#[cfg(test)]
pub(crate) mod testing {
    use std::io::{Read, Write};
    use std::net::TcpStream;

    /// One POST /mcp with a correct Host; returns (status, body).
    pub fn post(port: u16, headers: &str, body: &str) -> (u16, String) {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(
            stream,
            "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n{headers}\r\n",
            body.len()
        )
        .unwrap();
        stream.write_all(body.as_bytes()).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        let status = response.split_whitespace().nth(1).unwrap().parse().unwrap();
        let body = response.split("\r\n\r\n").nth(1).unwrap_or("").to_string();
        (status, body)
    }
}

#[cfg(test)]
mod tests {
    use super::testing::post;
    use super::*;
    use crate::mcp::rpc::testing::{sample_catalogue, FakeBackend};
    use serde_json::json;
    use std::io::{Read, Write};
    use std::net::TcpStream;

    fn fake() -> Arc<FakeBackend> {
        Arc::new(FakeBackend::new(Some(sample_catalogue()), |_| Ok(json!("done"))))
    }

    #[test]
    fn a_cp949_body_is_read_as_korean() {
        let (bytes, _, _) = encoding_rs::EUC_KR.encode("{\"note\":\"동적 주소\"}");
        assert!(std::str::from_utf8(&bytes).is_err());
        assert_eq!(decode_body(&bytes), "{\"note\":\"동적 주소\"}");
        assert_eq!(decode_body("한글".as_bytes()), "한글");
        // Neither UTF-8 nor CP949: replacement characters, not a panic.
        assert!(decode_body(&[0xff, 0xff, 0xff]).contains('\u{fffd}'));
    }

    #[test]
    fn a_cp949_request_over_http_reaches_the_tool_as_korean() {
        let backend = fake();
        let token = "f".repeat(64);
        let server = start(0, token.clone(), backend.clone(), "t".into()).unwrap();
        let (bytes, _, _) = encoding_rs::EUC_KR.encode(r#"{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_docs","arguments":{"q":"신호"}}}"#);
        let mut stream = TcpStream::connect(("127.0.0.1", server.port)).unwrap();
        write!(stream, "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAuthorization: Bearer {token}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", server.port, bytes.len()).unwrap();
        stream.write_all(&bytes).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        assert!(response.starts_with("HTTP/1.1 200"), "{response}");
        assert_eq!(backend.calls.lock().unwrap()[0].args["q"], "신호");
    }

    #[test]
    fn serves_json_rpc_over_http_with_auth_host_and_origin_checks() {
        let backend = fake();
        let token = "f".repeat(64);
        let server = start(0, token.clone(), backend.clone(), "test".into()).unwrap();
        let auth = format!("Authorization: Bearer {token}\r\n");

        let (status, body) = post(server.port, &auth, r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}"#);
        assert_eq!(status, 200);
        assert!(body.contains("\"protocolVersion\":\"2025-06-18\""), "{body}");
        assert!(body.contains("\"name\":\"waveformer\""), "{body}");

        assert_eq!(post(server.port, &auth, r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#).0, 202);

        let call = r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_docs","arguments":{}}}"#;
        assert_eq!(post(server.port, "", call).0, 401);
        assert_eq!(post(server.port, &format!("Authorization: Bearer {}\r\n", "0".repeat(64)), call).0, 401);
        assert_eq!(post(server.port, &format!("{auth}Origin: https://evil.example\r\n"), call).0, 403);

        // DNS rebinding: the right token with a foreign Host is still refused.
        let mut stream = TcpStream::connect(("127.0.0.1", server.port)).unwrap();
        write!(stream, "POST /mcp HTTP/1.1\r\nHost: evil.example:{}\r\nContent-Length: {}\r\nConnection: close\r\n{auth}\r\n{call}", server.port, call.len()).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        assert!(response.starts_with("HTTP/1.1 403"), "{response}");
        assert!(backend.calls.lock().unwrap().is_empty(), "rejected requests must not reach the tool");

        // GET and a wrong path.
        let mut stream = TcpStream::connect(("127.0.0.1", server.port)).unwrap();
        write!(stream, "GET /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n{auth}\r\n", server.port).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        assert!(response.starts_with("HTTP/1.1 405"), "{response}");
        let mut stream = TcpStream::connect(("127.0.0.1", server.port)).unwrap();
        write!(stream, "POST /other HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", server.port).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        assert!(response.starts_with("HTTP/1.1 404"), "{response}");

        let (status, body) = post(server.port, &auth, call);
        assert_eq!(status, 200, "{body}");
        assert_eq!(backend.calls.lock().unwrap().len(), 1);
        server.stop();
    }

    #[test]
    fn a_busy_port_is_reported_not_panicked() {
        let first = start(0, "a".repeat(64), fake(), "t".into()).unwrap();
        let error = start(first.port, "a".repeat(64), fake(), "t".into()).err().unwrap();
        assert!(error.contains("Couldn't open port"), "{error}");
    }

    #[test]
    fn the_33rd_concurrent_request_gets_503() {
        // Every call blocks until released, so 32 requests stay in flight.
        let gate = Arc::new(std::sync::Mutex::new(()));
        let held = gate.lock().unwrap();
        let backend = {
            let gate = gate.clone();
            Arc::new(FakeBackend::new(Some(sample_catalogue()), move |_| {
                drop(gate.lock().unwrap());
                Ok(json!("done"))
            }))
        };
        let token = "c".repeat(64);
        let server = start(0, token.clone(), backend, "t".into()).unwrap();
        let body = r#"{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_docs"}}"#;
        let mut open = Vec::new();
        for _ in 0..MAX_IN_FLIGHT {
            let mut stream = TcpStream::connect(("127.0.0.1", server.port)).unwrap();
            write!(stream, "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAuthorization: Bearer {token}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", server.port, body.len()).unwrap();
            open.push(stream);
        }
        std::thread::sleep(std::time::Duration::from_millis(500));
        let (status, _) = post(server.port, &format!("Authorization: Bearer {token}\r\n"), body);
        assert_eq!(status, 503);
        drop(held);
        for mut stream in open {
            let mut response = String::new();
            stream.read_to_string(&mut response).unwrap();
            assert!(response.starts_with("HTTP/1.1 200"), "{response}");
        }
    }
}
