// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `waveformer --mcp` is the stdio relay for MCP clients. It must run before anything else:
    // the single-instance plugin would forward these arguments to the running app and exit, and
    // the relay must never open a window.
    if std::env::args().nth(1).as_deref() == Some("--mcp") {
        std::process::exit(waveformer_lib::mcp::relay::run());
    }
    waveformer_lib::run();
}
