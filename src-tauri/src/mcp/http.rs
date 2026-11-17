//! The gatekeeper every request passes before it reaches the JSON-RPC layer.
//! Checks run in a fixed order: path, Host, Origin, token, method, size.

/// Body limit. MCP requests are small; anything bigger is not a normal client.
pub const MAX_BODY_BYTES: usize = 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rejection {
    pub status: u16,
    pub reason: &'static str,
}

fn header<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers
        .iter()
        .find(|(key, _)| key.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.as_str())
}

/// Compares two strings without an early exit, so timing does not leak how much of a guessed
/// token was right.
pub fn constant_time_eq(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Is `Host` this server's own address (`127.0.0.1:<port>` or `localhost:<port>`)? With DNS
/// rebinding an attacker's name can point at this address, but `Host` still carries the attacker's
/// name, so it is caught here (a second defence next to the token and `Origin` checks).
fn host_allowed(host: &str, port: u16) -> bool {
    let Some((name, number)) = host.trim().rsplit_once(':') else {
        return false;
    };
    (name.eq_ignore_ascii_case("127.0.0.1") || name.eq_ignore_ascii_case("localhost"))
        && number.parse::<u16>().ok() == Some(port)
}

/// Ok when the request may proceed, otherwise the status to answer with.
///
/// A request carrying `Origin` comes from a web page inside a browser. MCP clients are not
/// browsers and send none (`null` is tolerated), so any other value is refused even with a valid
/// token.
pub fn check_request(
    method: &str,
    path: &str,
    headers: &[(String, String)],
    token: &str,
    body_len: usize,
    port: u16,
) -> Result<(), Rejection> {
    let path = path.split('?').next().unwrap_or(path);
    if path != "/mcp" {
        return Err(Rejection { status: 404, reason: "No such path." });
    }
    if !header(headers, "Host").is_some_and(|host| host_allowed(host, port)) {
        return Err(Rejection {
            status: 403,
            reason: "Requests addressed to any name other than this server are refused.",
        });
    }
    if header(headers, "Origin").is_some_and(|origin| origin != "null") {
        return Err(Rejection { status: 403, reason: "Requests from browsers are refused." });
    }
    let presented = header(headers, "Authorization")
        .and_then(|value| value.strip_prefix("Bearer ").or_else(|| value.strip_prefix("bearer ")))
        .unwrap_or("")
        .trim();
    if presented.is_empty() || !constant_time_eq(presented, token) {
        return Err(Rejection { status: 401, reason: "The token is missing or wrong." });
    }
    if method != "POST" {
        return Err(Rejection { status: 405, reason: "Only POST is accepted." });
    }
    if body_len > MAX_BODY_BYTES {
        return Err(Rejection { status: 413, reason: "The request is too large." });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const TOKEN: &str = "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";
    const PORT: u16 = 47831;

    /// Test requests carry a correct `Host` unless the test says otherwise.
    fn headers(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
        let mut list: Vec<(String, String)> =
            pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        if !list.iter().any(|(k, _)| k.eq_ignore_ascii_case("host")) {
            list.push(("Host".into(), format!("127.0.0.1:{PORT}")));
        }
        list
    }

    fn bearer() -> String {
        format!("Bearer {TOKEN}")
    }

    fn status(method: &str, path: &str, h: &[(String, String)], len: usize) -> u16 {
        check_request(method, path, h, TOKEN, len, PORT).map_or_else(|r| r.status, |()| 200)
    }

    #[test]
    fn a_well_formed_request_passes() {
        let auth = bearer();
        assert_eq!(status("POST", "/mcp", &headers(&[("authorization", &auth)]), 10), 200);
        assert_eq!(status("POST", "/mcp?x=1", &headers(&[("Authorization", &auth), ("Origin", "null")]), 10), 200);
    }

    #[test]
    fn only_this_servers_own_host_is_accepted() {
        let auth = bearer();
        for host in [format!("127.0.0.1:{PORT}"), format!("localhost:{PORT}"), format!("LOCALHOST:{PORT}")] {
            assert_eq!(status("POST", "/mcp", &headers(&[("Authorization", &auth), ("Host", &host)]), 10), 200, "{host}");
        }
        for host in ["evil.example:47831", "127.0.0.1", "localhost", "127.0.0.1:1", "127.0.0.1.evil.example:47831", "[::1]:47831", ""] {
            assert_eq!(status("POST", "/mcp", &headers(&[("Authorization", &auth), ("Host", host)]), 10), 403, "{host}");
        }
        let no_host = vec![("Authorization".to_string(), auth)];
        assert_eq!(status("POST", "/mcp", &no_host, 10), 403);
    }

    #[test]
    fn missing_or_wrong_tokens_are_401() {
        assert_eq!(status("POST", "/mcp", &headers(&[]), 10), 401);
        assert_eq!(status("POST", "/mcp", &headers(&[("Authorization", "Bearer nope")]), 10), 401);
        assert_eq!(status("POST", "/mcp", &headers(&[("Authorization", "Bearer ")]), 10), 401);
        assert_eq!(status("POST", "/mcp", &headers(&[("Authorization", TOKEN)]), 10), 401);
    }

    #[test]
    fn browser_origins_are_403_even_with_a_token() {
        let auth = bearer();
        let h = headers(&[("Authorization", &auth), ("Origin", "https://evil.example")]);
        assert_eq!(status("POST", "/mcp", &h, 10), 403);
    }

    #[test]
    fn wrong_path_method_or_size_are_rejected() {
        let auth = bearer();
        let h = headers(&[("Authorization", &auth)]);
        assert_eq!(status("POST", "/other", &h, 10), 404);
        assert_eq!(status("GET", "/mcp", &h, 0), 405);
        assert_eq!(status("POST", "/mcp", &h, MAX_BODY_BYTES), 200);
        assert_eq!(status("POST", "/mcp", &h, MAX_BODY_BYTES + 1), 413);
    }

    #[test]
    fn checks_run_in_the_documented_order() {
        // Wrong path beats everything; Host beats Origin; Origin beats the token; the token beats the method.
        let bad = headers(&[("Origin", "https://evil.example"), ("Host", "evil.example:1")]);
        assert_eq!(status("GET", "/nope", &bad, 0), 404);
        assert_eq!(status("GET", "/mcp", &bad, 0), 403);
        let origin_only = headers(&[("Origin", "https://evil.example")]);
        assert_eq!(status("GET", "/mcp", &origin_only, 0), 403);
        assert_eq!(status("GET", "/mcp", &headers(&[]), 0), 401);
        let auth = bearer();
        assert_eq!(status("GET", "/mcp", &headers(&[("Authorization", &auth)]), MAX_BODY_BYTES + 1), 405);
    }

    #[test]
    fn token_comparison_needs_equal_bytes() {
        assert!(constant_time_eq("abc", "abc"));
        assert!(!constant_time_eq("abc", "abd"));
        assert!(!constant_time_eq("abc", "abcd"));
        assert!(!constant_time_eq("", "a"));
    }
}
