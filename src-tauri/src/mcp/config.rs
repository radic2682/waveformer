//! The persisted MCP settings: `mcp.json` in the app config dir, `{enabled, port, token}`.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const DEFAULT_PORT: u16 = 47831;
pub const MIN_PORT: u32 = 1024;
pub const IDENTIFIER: &str = "dev.waveformer.desktop";
const TOKEN_HEX_LEN: usize = 64;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct Config {
    pub enabled: bool,
    pub port: u16,
    pub token: String,
}

impl Default for Config {
    fn default() -> Self {
        Self { enabled: false, port: DEFAULT_PORT, token: String::new() }
    }
}

/// 32 random bytes as 64 lowercase hex characters.
pub fn new_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("the operating system random source is unavailable");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn token_ok(token: &str) -> bool {
    token.len() == TOKEN_HEX_LEN && token.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn path_in(dir: &Path) -> PathBuf {
    dir.join("mcp.json")
}

/// Reads the file as it is (the stdio relay uses this; it never writes).
pub fn read(dir: &Path) -> Option<Config> {
    let text = std::fs::read_to_string(path_in(dir)).ok()?;
    serde_json::from_str(&text).ok()
}

pub fn save(dir: &Path, config: &Config) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    let text = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    std::fs::write(path_in(dir), text).map_err(|e| format!("Couldn't write mcp.json: {e}"))
}

/// Loads the config for the app: a missing or unreadable file gives the defaults, and a short or
/// missing token is replaced (and the file rewritten).
pub fn load(dir: &Path) -> Config {
    let mut config = read(dir).unwrap_or_default();
    let mut dirty = !path_in(dir).exists();
    if u32::from(config.port) < MIN_PORT {
        config.port = DEFAULT_PORT;
        dirty = true;
    }
    if !token_ok(&config.token) {
        config.token = new_token();
        dirty = true;
    }
    if dirty {
        let _ = save(dir, &config);
    }
    config
}

/// The app config dir without a running Tauri app (what `app_config_dir()` returns for this
/// identifier): `%APPDATA%\<id>` on Windows, `~/Library/Application Support/<id>` on macOS,
/// `$XDG_CONFIG_HOME` or `~/.config` elsewhere.
pub fn default_config_dir() -> Option<PathBuf> {
    let base = if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from)
    } else if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Library").join("Application Support"))
    } else {
        std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
    };
    base.map(|b| b.join(IDENTIFIER))
}

#[cfg(test)]
pub(crate) fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("waveformer-mcp-test-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    dir
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_are_64_hex_and_differ() {
        let (a, b) = (new_token(), new_token());
        assert!(token_ok(&a));
        assert_ne!(a, b);
    }

    #[test]
    fn load_creates_the_file_with_defaults_and_keeps_the_token() {
        let dir = temp_dir("load");
        let first = load(&dir);
        assert!(!first.enabled);
        assert_eq!(first.port, DEFAULT_PORT);
        assert!(token_ok(&first.token));
        assert_eq!(load(&dir), first);
        assert_eq!(read(&dir), Some(first));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn short_or_odd_tokens_and_bad_ports_are_replaced() {
        let dir = temp_dir("short");
        save(&dir, &Config { enabled: true, port: 80, token: "short".into() }).unwrap();
        let config = load(&dir);
        assert!(config.enabled);
        assert_eq!(config.port, DEFAULT_PORT);
        assert!(token_ok(&config.token));
        std::fs::write(path_in(&dir), "not json").unwrap();
        assert!(token_ok(&load(&dir).token));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
