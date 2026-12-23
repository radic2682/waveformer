pub mod mcp;

use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

use tauri::Manager;

/// Files the app was launched with (file association or "open with"). The frontend takes them once
/// after it mounts; later requests arrive as `open-files` events from the single-instance callback.
#[derive(Default)]
struct LaunchFiles(Mutex<Vec<String>>);

fn is_openable(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    matches!(
        ext.as_deref(),
        Some("wavejson") | Some("json") | Some("json5") | Some("vcd")
    ) && path.is_file()
}

/// The path without `.` and `..` parts (`std::path::absolute` is newer than our minimum Rust).
fn tidy(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            part => out.push(part),
        }
    }
    out
}

/// Picks the openable file paths out of command-line arguments. `args` must not include the
/// executable. Relative paths are resolved against `cwd` when given, and `.`/`..` are removed: the path is
/// stored in the tab, the session and the recent list, where it has to work from any directory.
fn files_from_args<I: IntoIterator<Item = String>>(args: I, cwd: Option<&Path>) -> Vec<String> {
    args.into_iter()
        .filter(|a| !a.starts_with('-'))
        .map(|a| match cwd {
            Some(dir) if Path::new(&a).is_relative() => dir.join(&a),
            _ => Path::new(&a).to_path_buf(),
        })
        .map(|p| tidy(&p))
        .filter(|p| is_openable(p))
        .filter_map(|p| p.to_str().map(|s| s.to_string()))
        .collect()
}

/// Paths from outside the app are not in the fs scope (dialog picks and drops are added by their
/// plugins), so allow exactly these files for reading and saving.
#[cfg(desktop)]
fn allow_files(app: &tauri::AppHandle, paths: &[String]) {
    use tauri_plugin_fs::FsExt;
    let scope = app.fs_scope();
    for p in paths {
        let _ = scope.allow_file(p);
    }
}

#[tauri::command]
fn take_launch_files(state: tauri::State<'_, LaunchFiles>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

/// Opens the user manual on GitHub in the default browser. The address is fixed here, so the web view
/// cannot ask this command to open anything else.
#[tauri::command]
fn open_manual(lang: String) -> Result<(), String> {
    let file = if lang == "ko" { "ko" } else { "en" };
    let url = format!("https://github.com/radic2682/waveformer/blob/main/docs/manual/{file}.md");
    #[cfg(windows)]
    let mut cmd = {
        use std::os::windows::process::CommandExt;
        let mut c = std::process::Command::new("rundll32");
        c.args(["url.dll,FileProtocolHandler", &url]).creation_flags(0x0800_0000);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(&url);
        c
    };
    #[cfg(all(not(windows), not(target_os = "macos")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&url);
        c
    };
    cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // Must be the first plugin. A second launch (for example double-clicking another .wavejson)
    // hands its arguments to the running window instead of starting a new app.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
        use tauri::Emitter;
        let files = files_from_args(argv.into_iter().skip(1), Some(Path::new(&cwd)));
        if !files.is_empty() {
            allow_files(app, &files);
            let _ = app.emit("open-files", files);
        }
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }
    }));

    let builder = builder
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(LaunchFiles::default())
        .invoke_handler(tauri::generate_handler![
            take_launch_files,
            open_manual,
            mcp::commands::mcp_register,
            mcp::commands::mcp_reply,
            mcp::commands::mcp_status,
            mcp::commands::mcp_set_enabled,
            mcp::commands::mcp_set_port,
            mcp::commands::mcp_regenerate_token,
            mcp::commands::mcp_allow_path,
        ])
        .setup(|app| {
            mcp::commands::init(app)?;
            let cwd = std::env::current_dir().ok();
            let files = files_from_args(std::env::args().skip(1), cwd.as_deref());
            #[cfg(desktop)]
            allow_files(app.handle(), &files);
            *app.state::<LaunchFiles>().0.lock().unwrap() = files;
            Ok(())
        });

    // 창 위치만 다음 실행에 복원한다. 높이는 화면(JS)이 내용물에 맞춰 정한다.
    #[cfg(desktop)]
    let builder = builder.plugin(
        tauri_plugin_window_state::Builder::default()
            .with_state_flags(
                tauri_plugin_window_state::StateFlags::POSITION
                    | tauri_plugin_window_state::StateFlags::MAXIMIZED,
            )
            .build(),
    );

    // Update checks need the endpoint and public key from the release build's config override
    // (scripts/write-updater-config.mjs); a plain build has none and never updates.
    // The process plugin provides the restart after an update is installed.
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());

    builder
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relative_launch_paths_become_absolute() {
        let dir = std::env::temp_dir().join(format!("wf-args-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        let file = dir.join("diagram.wavejson");
        std::fs::write(&file, "{}").unwrap();
        let want = vec![file.to_str().unwrap().to_string()];
        for arg in ["diagram.wavejson", "./diagram.wavejson", "sub/../diagram.wavejson"] {
            assert_eq!(files_from_args([arg.to_string()], Some(&dir)), want, "{arg}");
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
