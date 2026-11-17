//! Limits that keep an outside AI from writing or reading too much at once. Enforced in Rust
//! before a request reaches the webview, and on the way back.

use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::{json, Value};

pub const MAX_RESPONSE_BYTES: usize = 200_000;
pub const WRITES_PER_MINUTE: usize = 120;

/// Sliding one-minute window over write calls.
pub struct WriteLimiter {
    window: Mutex<VecDeque<Instant>>,
}

impl Default for WriteLimiter {
    fn default() -> Self {
        Self::new()
    }
}

impl WriteLimiter {
    pub const fn new() -> Self {
        Self { window: Mutex::new(VecDeque::new()) }
    }

    /// Accepts one write at `now`, or returns how many seconds to wait before retrying.
    pub fn take(&self, now: Instant) -> Result<(), u64> {
        let mut window = self.window.lock().unwrap_or_else(|p| p.into_inner());
        while window.front().is_some_and(|at| now.saturating_duration_since(*at) >= Duration::from_secs(60)) {
            window.pop_front();
        }
        if window.len() >= WRITES_PER_MINUTE {
            let oldest = *window.front().expect("non-empty");
            let wait = Duration::from_secs(60).saturating_sub(now.saturating_duration_since(oldest));
            let retry = wait.as_secs() + u64::from(wait.subsec_nanos() > 0);
            return Err(retry.max(1));
        }
        window.push_back(now);
        Ok(())
    }
}

/// Text of the "slow down" error a refused write gets.
pub fn rate_limited_text(retry_after_s: u64) -> String {
    json!({
        "error": "rate_limited",
        "message": format!("More than {WRITES_PER_MINUTE} write calls in a minute. Batch your edits and retry."),
        "retry_after_s": retry_after_s,
    })
    .to_string()
}

/// Cuts a tool result that serializes to more than 200 KB: the text parts are joined and
/// shortened on a character boundary, a hint says how to ask for less, and images (which cannot be
/// cut) are dropped with a note. Results within the limit are returned untouched.
pub fn cap_tool_result(result: Value) -> Value {
    let original = result.to_string().len();
    if original <= MAX_RESPONSE_BYTES {
        return result;
    }
    let mut text = String::new();
    let mut dropped_images = 0;
    if let Some(parts) = result.get("content").and_then(Value::as_array) {
        for part in parts {
            match part.get("type").and_then(Value::as_str) {
                Some("text") => {
                    if let Some(t) = part.get("text").and_then(Value::as_str) {
                        if !text.is_empty() {
                            text.push('\n');
                        }
                        text.push_str(t);
                    }
                }
                _ => dropped_images += 1,
            }
        }
    }
    let hint = format!(
        "\n[Response was cut at 200 KB (original {original} bytes{}). Narrow the request (fewer rows or cycles, a smaller range, or a single doc) and call again.]",
        if dropped_images > 0 { format!(", {dropped_images} non-text part(s) dropped") } else { String::new() }
    );
    // Leave room for JSON escaping of the text (quotes, newlines) on top of the raw length.
    let mut end = (MAX_RESPONSE_BYTES / 2).saturating_sub(hint.len()).min(text.len());
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    text.truncate(end);
    text.push_str(&hint);
    json!({
        "content": [{"type": "text", "text": text}],
        "isError": result.get("isError").and_then(Value::as_bool).unwrap_or(false),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_121st_write_in_a_minute_is_refused_with_retry_after() {
        let limiter = WriteLimiter::new();
        let start = Instant::now();
        for _ in 0..WRITES_PER_MINUTE {
            limiter.take(start).unwrap();
        }
        assert_eq!(limiter.take(start + Duration::from_secs(10)), Err(50));
        assert!(limiter.take(start + Duration::from_secs(61)).is_ok());
        let text: Value = serde_json::from_str(&rate_limited_text(50)).unwrap();
        assert_eq!(text["error"], "rate_limited");
        assert_eq!(text["retry_after_s"], 50);
    }

    #[test]
    fn oversized_results_are_truncated_on_a_char_boundary_with_a_hint() {
        let big = json!({"content": [{"type": "text", "text": "가".repeat(100_000)}, {"type": "image", "data": "x", "mimeType": "image/png"}], "isError": false});
        let capped = cap_tool_result(big);
        let text = capped["content"][0]["text"].as_str().unwrap();
        assert!(capped.to_string().len() <= MAX_RESPONSE_BYTES);
        assert!(text.contains("cut at 200 KB"));
        assert!(text.contains("1 non-text"));
        let small = json!({"content": [{"type": "text", "text": "ok"}]});
        assert_eq!(cap_tool_result(small.clone()), small);
    }

    #[test]
    fn a_result_just_under_the_limit_is_untouched() {
        let body = "a".repeat(MAX_RESPONSE_BYTES - 100);
        let value = json!({"content": [{"type": "text", "text": body}]});
        assert!(value.to_string().len() <= MAX_RESPONSE_BYTES);
        assert_eq!(cap_tool_result(value.clone()), value);
    }
}
