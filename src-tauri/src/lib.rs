//! Maybe Pile on Tauri 2: the thin desktop shell (Part 3, strangler migration).
//!
//! The shell owns windows, the single command the renderer may call (`mp_call`), the read-only
//! artwork scheme and plugins. Business logic lives in the crates (`mp-core`, `mp-db`, …).
//! Every request is checked against the generated channel allowlist (`channels.json`, from
//! `API_SHAPE`), size-capped, and answered in the same `Result<T>` shape as Electron.
//! Channels whose backend has not moved to Rust yet answer with a calm, structured error.
#![forbid(unsafe_code)]

use mp_core::error::{ErrorCode, UserSafeError};
use mp_core::paths::{resolve_data_location, DataLocation};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::Instant;
use tauri::http::{Request, Response};
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

pub const MAX_PAYLOAD_BYTES: usize = 2 * 1024 * 1024;
const CHANNELS_JSON: &str = include_str!("../channels.json");

pub struct AppState {
    pub data: DataLocation,
    pub started: Instant,
    pub channels: HashSet<String>,
    /// Webview compatibility probe mode (docs/migration/webview-compat.md): where to write the
    /// report, and whether to exit afterwards. Only ever set from the environment at startup.
    pub compat_out: Option<PathBuf>,
}

pub fn allowed_channels() -> HashSet<String> {
    let v: Value = serde_json::from_str(CHANNELS_JSON).expect("generated channels.json");
    v["channels"]
        .as_array()
        .map(|a| a.iter().filter_map(|c| c.as_str().map(str::to_string)).collect())
        .unwrap_or_default()
}

fn ok(value: Value) -> Value {
    json!({ "ok": true, "value": value })
}

fn err(e: UserSafeError) -> Value {
    json!({ "ok": false, "error": e })
}

/// Channels already served by Rust in this build. Everything else is "not moved yet".
pub const PORTED_CHANNELS: &[&str] = &["app:info"];

/// Pure request handling (no Tauri types), so it is unit-testable.
pub fn handle_call(state: &AppState, channel: &str, payload: &Value, webview: &str) -> Value {
    if channel.len() > 64 || !state.channels.contains(channel) {
        return err(UserSafeError::new(ErrorCode::Validation, "Unknown request."));
    }
    if serde_json::to_vec(payload).map(|b| b.len()).unwrap_or(usize::MAX) > MAX_PAYLOAD_BYTES {
        return err(UserSafeError::new(ErrorCode::TooLarge, "That request is too large."));
    }
    match channel {
        "app:info" => {
            if !payload.is_null() {
                return err(UserSafeError::new(ErrorCode::Validation, "This request takes no input."));
            }
            ok(app_info(state, webview))
        }
        _ => err(UserSafeError::new(
            ErrorCode::Internal,
            "This part of Maybe Pile has not moved to the new app engine yet.",
        )
        .with_recovery("Use the regular (Electron) build of Maybe Pile until this preview is complete.")),
    }
}

fn app_info(state: &AppState, webview: &str) -> Value {
    let sqlite = rusqlite_version();
    json!({
        "name": "Maybe Pile",
        "version": env!("CARGO_PKG_VERSION"),
        "tagline": "Someday, maybe. Now organized.",
        "electron": "",
        "chrome": webview,
        "node": "",
        "sqlite": sqlite,
        "schemaVersion": mp_db::latest_schema_version(),
        "platform": format!("{} {}", std::env::consts::OS, std::env::consts::ARCH),
        "portable": state.data.portable,
        "dataLocationLabel": state.data.dir.display().to_string(),
        "dataLocationNotice": state.data.notice,
        "secretStorage": "os-encrypted",
        "upgradeNotice": Value::Null,
        "recoveryNotice": Value::Null,
        "backupLocationLabel": state.data.dir.join("backups").display().to_string(),
        "readOnly": false,
        "extraNotices": ["Preview: this build runs on Tauri. Most features still need the regular build."],
        "libraryName": Value::Null,
    })
}

fn rusqlite_version() -> String {
    // An in-memory library answers without touching user data.
    mp_db::Library::open(Path::new(":memory:"), mp_db::Mode::ReadWrite).map(|l| l.sqlite_version()).unwrap_or_default()
}

#[tauri::command]
fn mp_call(state: State<'_, AppState>, channel: String, payload: Value) -> Value {
    let webview = tauri::webview_version().unwrap_or_default();
    handle_call(&state, &channel, &payload, &webview)
}

/// Which probe to run: "startup" (time to the first heading only) or the full probe.
#[tauri::command]
fn compat_mode(state: State<'_, AppState>) -> Option<String> {
    state.compat_out.as_ref()?;
    Some(std::env::var("MP_COMPAT_MODE").unwrap_or_else(|_| "full".into()))
}

/// Webview compatibility probe results (only accepted in probe mode; see compat.html).
#[tauri::command]
fn compat_report(app: AppHandle, state: State<'_, AppState>, report: Value) -> Result<(), String> {
    let Some(out) = state.compat_out.clone() else { return Err("not in probe mode".into()) };
    let mut report = report;
    report["shell"] = json!({
        "msSinceProcessStart": state.started.elapsed().as_millis() as u64,
        "webview": tauri::webview_version().unwrap_or_default(),
        "os": std::env::consts::OS,
    });
    let text = serde_json::to_string_pretty(&report).map_err(|_| "bad report".to_string())?;
    if text.len() > 1_000_000 {
        return Err("report too large".into());
    }
    std::fs::write(&out, text).map_err(|_| "could not write the report".to_string())?;
    // Partial reports (one per probe stage) are written too, so a hang shows where it stopped.
    if report["done"] == true && std::env::var("MP_COMPAT_EXIT").as_deref() == Ok("1") {
        app.exit(0);
    }
    Ok(())
}

/// `^[0-9a-z.]{1,80}$` without "..": the same rule as the artwork table's CHECK constraint.
pub fn valid_art_name(name: &str) -> bool {
    (1..=80).contains(&name.len())
        && name.bytes().all(|b| b.is_ascii_digit() || b.is_ascii_lowercase() || b == b'.')
        && !name.contains("..")
}

/// Read-only artwork scheme: `maybepile-art://file/<name>` serves `<data>/artwork/<name>`.
/// GET only, names validated, no directory traversal, nosniff. Remote and preview proxies are
/// not ported yet (they need the Rust provider layer) and answer 404.
pub fn artwork_response(data_dir: &Path, method: &str, path: &str, host: &str) -> Response<Vec<u8>> {
    let status = |s: u16| Response::builder().status(s).body(Vec::new()).expect("static response");
    if method != "GET" {
        return status(405);
    }
    // WebKitGTK and WKWebView request maybepile-art://file/<name>. WebView2 loads
    // http://maybepile-art.localhost/file/<name>, which wry hands over as
    // maybepile-art://localhost/file/<name> (seen in the Windows probe run).
    let (kind, name) = match host {
        "file" => ("file", path.trim_start_matches('/')),
        "localhost" | "maybepile-art.localhost" => match path.trim_start_matches('/').split_once('/') {
            Some((k, n)) => (k, n),
            None => return status(404),
        },
        _ => return status(404),
    };
    if kind != "file" || !valid_art_name(name) {
        return status(404);
    }
    match std::fs::read(data_dir.join("artwork").join(name)) {
        Ok(bytes) => Response::builder()
            .status(200)
            .header("content-type", if name.ends_with(".png") { "image/png" } else { "image/jpeg" })
            .header("x-content-type-options", "nosniff")
            .body(bytes)
            .unwrap_or_else(|_| status(500)),
        Err(_) => status(404),
    }
}

fn data_location(app: &AppHandle) -> DataLocation {
    let app_data = app.path().config_dir().unwrap_or_else(|_| PathBuf::from("."));
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf))
        .unwrap_or_else(|| PathBuf::from("."));
    let writable = |p: &Path| {
        std::fs::create_dir_all(p).is_ok() && {
            let probe = p.join(".write-test");
            let ok = std::fs::write(&probe, b"").is_ok();
            let _ = std::fs::remove_file(probe);
            ok
        }
    };
    resolve_data_location(&|k| std::env::var(k).ok(), &app_data, &exe_dir, &|p: &Path| p.exists(), &writable)
}

pub fn run() {
    let started = Instant::now();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .register_uri_scheme_protocol("maybepile-art", |ctx, req: Request<Vec<u8>>| {
            let state = ctx.app_handle().state::<AppState>();
            let host = req.uri().host().unwrap_or_default().to_string();
            if state.compat_out.is_some() {
                eprintln!("[probe] artwork request {}", req.uri());
            }
            artwork_response(&state.data.dir, req.method().as_str(), req.uri().path(), &host)
        })
        .setup(move |app| {
            let data = data_location(app.handle());
            let compat_out = std::env::var("MP_COMPAT_OUT").ok().filter(|p| !p.is_empty()).map(PathBuf::from);
            let (label, page) = if compat_out.is_some() { ("compat", "compat.html") } else { ("main", "index.html") };
            let probe = compat_out.is_some();
            app.manage(AppState { data, started, channels: allowed_channels(), compat_out });
            WebviewWindowBuilder::new(app, label, WebviewUrl::App(page.into()))
                .on_page_load(move |w, p| {
                    if probe {
                        eprintln!(
                            "[probe] {:?} {} ({} ms)",
                            p.event(),
                            w.url().map(|u| u.to_string()).unwrap_or_default(),
                            started.elapsed().as_millis()
                        );
                    }
                })
                // HTML5 drag and drop (covers, files) must reach the page as in Electron; Tauri's
                // native file-drop handler would swallow those events on Windows.
                .disable_drag_drop_handler()
                .title("Maybe Pile")
                .inner_size(1280.0, 860.0)
                .min_inner_size(360.0, 480.0)
                .build()?;
            #[cfg(target_os = "linux")]
            if probe {
                if let Some(w) = app.get_webview_window(label) {
                    let _ = w.with_webview(|pw| {
                        use webkit2gtk::{SettingsExt, WebViewExt};
                        if let Some(s) = pw.inner().settings() {
                            s.set_enable_write_console_messages_to_stdout(true);
                        }
                    });
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![mp_call, compat_mode, compat_report])
        .run(tauri::generate_context!())
        .expect("Maybe Pile could not start");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state() -> AppState {
        AppState {
            data: DataLocation { dir: PathBuf::from("/tmp/mp"), portable: false, notice: None },
            started: Instant::now(),
            channels: allowed_channels(),
            compat_out: None,
        }
    }

    #[test]
    fn allowlist_comes_from_api_shape() {
        let c = allowed_channels();
        assert!(c.len() > 300);
        assert!(c.contains("app:info") && c.contains("items:query"));
    }

    #[test]
    fn hostile_calls_get_structured_errors() {
        let s = state();
        let r = handle_call(&s, "fs:readAll", &Value::Null, "");
        assert_eq!(r["error"]["code"], "VALIDATION");
        let r = handle_call(&s, &"x".repeat(10_000), &Value::Null, "");
        assert_eq!(r["error"]["code"], "VALIDATION");
        let big = Value::String("a".repeat(MAX_PAYLOAD_BYTES + 1));
        assert_eq!(handle_call(&s, "items:query", &big, "")["error"]["code"], "TOO_LARGE");
        assert_eq!(handle_call(&s, "app:info", &json!({"x": 1}), "")["error"]["code"], "VALIDATION");
        let r = handle_call(&s, "items:query", &json!({}), "");
        assert_eq!(r["ok"], false);
        assert_eq!(r["error"]["code"], "INTERNAL");
        assert!(r["error"]["recovery"].is_string());
    }

    #[test]
    fn app_info_matches_the_typescript_shape() {
        let r = handle_call(&state(), "app:info", &Value::Null, "WebKitGTK 2.48");
        assert_eq!(r["ok"], true);
        let v = &r["value"];
        for k in [
            "name",
            "version",
            "tagline",
            "electron",
            "chrome",
            "node",
            "sqlite",
            "schemaVersion",
            "platform",
            "portable",
            "dataLocationLabel",
            "dataLocationNotice",
            "secretStorage",
            "upgradeNotice",
            "recoveryNotice",
            "backupLocationLabel",
            "readOnly",
        ] {
            assert!(v.get(k).is_some(), "app:info.{k}");
        }
        assert_eq!(v["schemaVersion"], 9);
        assert_eq!(v["version"], "3.0.0");
    }

    #[test]
    fn artwork_scheme_is_read_only_and_traversal_proof() {
        let dir = std::env::temp_dir().join(format!("mp-art-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("artwork")).unwrap();
        std::fs::write(dir.join("artwork").join("abc123.png"), b"png").unwrap();
        std::fs::write(dir.join("secret.txt"), b"no").unwrap();
        let ok = artwork_response(&dir, "GET", "/abc123.png", "file");
        assert_eq!((ok.status().as_u16(), ok.body().as_slice()), (200, b"png".as_slice()));
        assert_eq!(ok.headers()["x-content-type-options"], "nosniff");
        // WebView2 forms (as loaded, and as wry passes it to the handler).
        assert_eq!(artwork_response(&dir, "GET", "/file/abc123.png", "maybepile-art.localhost").status(), 200);
        assert_eq!(artwork_response(&dir, "GET", "/file/abc123.png", "localhost").status(), 200);
        assert_ne!(artwork_response(&dir, "GET", "/file/../secret.txt", "localhost").status(), 200);
        assert_ne!(artwork_response(&dir, "GET", "/abc123.png", "localhost").status(), 200);
        for (m, p, h) in [
            ("POST", "/abc123.png", "file"),
            ("GET", "/../secret.txt", "file"),
            ("GET", "/..%2Fsecret.txt", "file"),
            ("GET", "/ABC.png", "file"),
            ("GET", "/remote/0f8fad5b-d9cb-469f-a165-70867728950e", "maybepile-art.localhost"),
            ("GET", "/abc123.png", "evil"),
            ("GET", "/file/abc123.png", "evil.localhost"),
        ] {
            assert_ne!(artwork_response(&dir, m, p, h).status(), 200, "{m} {h}{p}");
        }
    }
}
