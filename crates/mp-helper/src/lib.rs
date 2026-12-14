//! Headless reminder helper core, port of `src/notifications/helper.ts` (scheduled mode).
//!
//! Contract (docs/notifications.md, "The helper"):
//! - never creates a window; no network of any kind (this crate links no HTTP or TLS code);
//! - opens each library READ-ONLY and only if its schema version is exactly the one this
//!   build understands (never migrates);
//! - writes only notify-state.sqlite (claims, history, lease);
//! - one check at a time (lease), quick exit.
//!
//! Exit codes (same as TypeScript): 0 done (including "nothing to do"), 2 bad arguments,
//! 3 nothing checked because of a schema mismatch, 4 state DB unavailable, 5 timed out,
//! 1 unexpected error.
//!
//! Status: the candidate planner (the 18 notification categories in
//! `src/notifications/engine/`) is NOT ported yet; [`Planner`] is the seam it plugs into.
//! Until then the Electron app's `--reminder-check` entry remains the shipping helper.
#![forbid(unsafe_code)]

use mp_db::{Library, Mode};
use mp_notify::{NotifyState, Planned};
use serde::Deserialize;
use std::path::{Path, PathBuf};

pub mod exit {
    pub const OK: i32 = 0;
    pub const UNEXPECTED: i32 = 1;
    pub const BAD_ARGS: i32 = 2;
    pub const SCHEMA_MISMATCH: i32 = 3;
    pub const STATE_UNAVAILABLE: i32 = 4;
    pub const TIMEOUT: i32 = 5;
}

pub const STATE_FILE: &str = "notify-state.sqlite";
pub const LEASE_TTL_MS: i64 = 60_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Args {
    pub data_dir: Option<PathBuf>,
    pub dry_run: bool,
}

/// Strict argument parsing: only known flags, one absolute data dir without control characters.
pub fn parse_args<S: AsRef<str>>(argv: &[S]) -> Option<Args> {
    let mut out = Args { data_dir: None, dry_run: false };
    let mut i = 0;
    while i < argv.len() {
        match argv[i].as_ref() {
            "--reminder-check" => {}
            "--dry-run" => out.dry_run = true,
            "--data-dir" => {
                i += 1;
                let v = argv.get(i)?.as_ref();
                let bad = v.chars().any(|c| (c as u32) < 0x20 || c == '"');
                if v.is_empty() || !Path::new(v).is_absolute() || bad || v.encode_utf16().count() > 1000 {
                    return None;
                }
                out.data_dir = Some(PathBuf::from(v));
            }
            _ => return None,
        }
        i += 1;
    }
    Some(out)
}

/* ------------------------------------------------------------------ libraries.json */

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Registry {
    version: u32,
    active: String,
    libraries: Vec<RegistryEntry>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct RegistryEntry {
    id: String,
    name: String,
    #[allow(dead_code)]
    created_at: String,
}

fn valid_id(id: &str) -> bool {
    (1..=40).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LibraryEntry {
    pub id: String,
    pub name: String,
    pub dir: PathBuf,
}

/// A library's folder is derived from its id, never read from the file, so a tampered registry
/// cannot point the helper at arbitrary paths. Invalid registries fall back to the default.
pub fn list_libraries(data_dir: &Path) -> Vec<LibraryEntry> {
    let default = || LibraryEntry { id: "default".into(), name: "My library".into(), dir: data_dir.to_path_buf() };
    let Ok(text) = std::fs::read_to_string(data_dir.join("libraries.json")) else { return vec![default()] };
    let Ok(r) = serde_json::from_str::<Registry>(&text) else { return vec![default()] };
    let ok = r.version == 1
        && valid_id(&r.active)
        && (1..=50).contains(&r.libraries.len())
        && r.libraries.iter().all(|l| valid_id(&l.id) && (1..=60).contains(&l.name.chars().count()));
    if !ok {
        return vec![default()];
    }
    let mut out: Vec<LibraryEntry> = r
        .libraries
        .into_iter()
        .map(|l| {
            let dir = if l.id == "default" { data_dir.to_path_buf() } else { data_dir.join("libraries").join(&l.id) };
            LibraryEntry { id: l.id, name: l.name, dir }
        })
        .collect();
    if !out.iter().any(|l| l.id == "default") {
        out.insert(0, default());
    }
    out
}

/* ------------------------------------------------------------------ seams */

/// A notification ready to show (title/body already rendered at the user's privacy level).
#[derive(Debug, Clone)]
pub struct Ready {
    pub planned: Planned,
    pub title: String,
    pub body: String,
    pub open_url: String,
}

/// Produces due notifications for one library. The engine port plugs in here.
pub trait Planner {
    fn plan(&self, library_id: &str, lib: &Library, now_iso: &str) -> Result<Vec<Ready>, String>;
}

/// The engine has not been ported to Rust yet: plans nothing, and says so.
pub struct NotPortedPlanner;

impl Planner for NotPortedPlanner {
    fn plan(&self, _: &str, _: &Library, _: &str) -> Result<Vec<Ready>, String> {
        Ok(Vec::new())
    }
}

/// Shows a notification. Errors are short, plain reasons (no paths); `Unsupported` means the
/// platform has no way to show it (recorded as such, not retried).
pub enum DeliveryError {
    Failed(String),
    Unsupported(String),
}

pub trait Deliverer {
    fn name(&self) -> &'static str;
    fn deliver(&self, n: &Ready) -> Result<(), DeliveryError>;
}

/// Linux fallback: `notify-send` with the desktop-entry hint, run without a shell. Direct
/// D-Bus delivery (`org.freedesktop.Notifications`) is not ported yet.
pub struct NotifySend;

impl Deliverer for NotifySend {
    fn name(&self) -> &'static str {
        "linux-notify-send"
    }
    fn deliver(&self, n: &Ready) -> Result<(), DeliveryError> {
        let status = std::process::Command::new("notify-send")
            .arg("--app-name=Maybe Pile")
            .arg("--hint=string:desktop-entry:maybe-pile")
            .arg("--")
            .arg(&n.title)
            .arg(&n.body)
            .status();
        match status {
            Ok(s) if s.success() => Ok(()),
            Ok(_) => Err(DeliveryError::Failed("notify-send failed".into())),
            Err(_) => Err(DeliveryError::Unsupported("notify-send is not installed".into())),
        }
    }
}

/// Platforms without a ported adapter (Windows toast with the AUMID is not ported yet).
pub struct Unsupported;

impl Deliverer for Unsupported {
    fn name(&self) -> &'static str {
        "unsupported"
    }
    fn deliver(&self, _: &Ready) -> Result<(), DeliveryError> {
        Err(DeliveryError::Unsupported("no notification adapter on this platform".into()))
    }
}

/* ------------------------------------------------------------------ run */

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HelperResult {
    pub code: i32,
    pub delivered: usize,
    pub checked_libraries: usize,
    pub reason: Option<&'static str>,
}

pub struct Options<'a> {
    pub data_dir: &'a Path,
    pub now_iso: String,
    pub dry_run: bool,
    pub planner: &'a dyn Planner,
    pub deliverer: &'a dyn Deliverer,
    pub holder: String,
}

fn result(code: i32, delivered: usize, checked: usize, reason: Option<&'static str>) -> HelperResult {
    HelperResult { code, delivered, checked_libraries: checked, reason }
}

pub fn run(opts: &Options<'_>) -> HelperResult {
    if !opts.data_dir.is_absolute() || !opts.data_dir.is_dir() {
        return result(exit::BAD_ARGS, 0, 0, Some("bad data dir"));
    }
    let mut state = match NotifyState::open(&opts.data_dir.join(STATE_FILE)) {
        Ok(s) => s,
        Err(_) => return result(exit::STATE_UNAVAILABLE, 0, 0, Some("state unavailable")),
    };
    if !opts.dry_run {
        match state.acquire_lease(&opts.holder, LEASE_TTL_MS, &opts.now_iso) {
            Ok(true) => {}
            Ok(false) => return result(exit::OK, 0, 0, Some("another check is running")),
            Err(_) => return result(exit::STATE_UNAVAILABLE, 0, 0, Some("state unavailable")),
        }
    }
    let r = check_libraries(opts, &mut state);
    if !opts.dry_run {
        let _ = state.release_lease(&opts.holder);
    }
    r
}

fn check_libraries(opts: &Options<'_>, state: &mut NotifyState) -> HelperResult {
    let libs: Vec<LibraryEntry> =
        list_libraries(opts.data_dir).into_iter().filter(|l| l.dir.join("library.sqlite").is_file()).collect();
    let latest = mp_db::latest_schema_version();
    let (mut checked, mut mismatch, mut delivered) = (0, 0, 0);
    for l in &libs {
        // Read-only, exact schema only: a newer (or not yet migrated) library is never touched.
        let Ok(lib) = Library::open(&l.dir.join("library.sqlite"), Mode::ReadOnly) else {
            mismatch += 1;
            continue;
        };
        if lib.schema_version().ok() != Some(latest) {
            mismatch += 1;
            continue;
        }
        checked += 1;
        let Ok(ready) = opts.planner.plan(&l.id, &lib, &opts.now_iso) else { continue };
        for n in ready {
            if opts.dry_run {
                continue;
            }
            match state.claim(&l.id, &n.planned, "scheduled", &opts.now_iso) {
                Ok(true) => {}
                _ => continue, // taken by the app or another run: never shown twice
            }
            match opts.deliverer.deliver(&n) {
                Ok(()) => {
                    let _ = state.mark_delivered(&l.id, &n.planned.key, opts.deliverer.name(), &opts.now_iso);
                    delivered += 1;
                }
                Err(DeliveryError::Failed(why)) => {
                    let _ = state.mark_failed(&l.id, &n.planned.key, &why, opts.deliverer.name(), &opts.now_iso, false);
                }
                Err(DeliveryError::Unsupported(why)) => {
                    let _ = state.mark_failed(&l.id, &n.planned.key, &why, opts.deliverer.name(), &opts.now_iso, true);
                }
            }
        }
    }
    if checked == 0 && mismatch > 0 {
        return result(exit::SCHEMA_MISMATCH, 0, 0, Some("schema mismatch"));
    }
    result(exit::OK, delivered, checked, None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    const NOW: &str = "2026-12-13T09:00:00.000Z";

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mp-helper-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn library(dir: &Path) {
        let mut lib = Library::open(&dir.join("library.sqlite"), Mode::ReadWrite).unwrap();
        mp_db::migrate(&mut lib, mp_db::MigrateOptions::default()).unwrap();
    }

    struct Fixed(Vec<&'static str>);
    impl Planner for Fixed {
        fn plan(&self, _: &str, _: &Library, now: &str) -> Result<Vec<Ready>, String> {
            Ok(self
                .0
                .iter()
                .map(|k| Ready {
                    planned: Planned::single(k, "custom", None, now),
                    title: "Reminder".into(),
                    body: "Time for something".into(),
                    open_url: "maybepile://open".into(),
                })
                .collect())
        }
    }

    #[derive(Default)]
    struct Recorder(RefCell<Vec<String>>);
    impl Deliverer for Recorder {
        fn name(&self) -> &'static str {
            "test"
        }
        fn deliver(&self, n: &Ready) -> Result<(), DeliveryError> {
            self.0.borrow_mut().push(n.planned.key.clone());
            Ok(())
        }
    }

    fn opts<'a>(dir: &'a Path, p: &'a dyn Planner, d: &'a dyn Deliverer) -> Options<'a> {
        Options {
            data_dir: dir,
            now_iso: NOW.into(),
            dry_run: false,
            planner: p,
            deliverer: d,
            holder: "helper:test".into(),
        }
    }

    #[test]
    fn args_are_strict() {
        let abs = if cfg!(windows) { r"C:\Data" } else { "/data" };
        assert_eq!(
            parse_args(&["--reminder-check", "--data-dir", abs]),
            Some(Args { data_dir: Some(abs.into()), dry_run: false })
        );
        assert_eq!(parse_args(&["--dry-run"]), Some(Args { data_dir: None, dry_run: true }));
        assert_eq!(parse_args(&["--data-dir", "relative/dir"]), None);
        assert_eq!(parse_args(&["--data-dir"]), None);
        assert_eq!(parse_args(&["--data-dir", &format!("{abs}\n")]), None);
        assert_eq!(parse_args(&["--evil"]), None);
    }

    #[test]
    fn delivers_once_then_never_again() {
        let dir = temp("once");
        library(&dir);
        let (p, d) = (Fixed(vec!["custom:a:2026-12-13", "custom:b:2026-12-13"]), Recorder::default());
        let r = run(&opts(&dir, &p, &d));
        assert_eq!((r.code, r.delivered, r.checked_libraries), (exit::OK, 2, 1));
        let again = run(&opts(&dir, &p, &d));
        assert_eq!(again.delivered, 0, "second run shows nothing");
        assert_eq!(d.0.borrow().len(), 2);
    }

    #[test]
    fn never_touches_newer_or_unmigrated_libraries() {
        let dir = temp("newer");
        library(&dir);
        let c = rusqlite_conn(&dir);
        c.conn
            .execute("INSERT INTO schema_migrations VALUES (10, 'future', 'x', '2030-01-01T00:00:00.000Z')", [])
            .unwrap();
        drop(c);
        let before = std::fs::read(dir.join("library.sqlite")).unwrap();
        let (p, d) = (Fixed(vec!["k"]), Recorder::default());
        let r = run(&opts(&dir, &p, &d));
        assert_eq!((r.code, r.delivered), (exit::SCHEMA_MISMATCH, 0));
        assert_eq!(std::fs::read(dir.join("library.sqlite")).unwrap(), before, "library bytes unchanged");
    }

    fn rusqlite_conn(dir: &Path) -> mp_db::Library {
        Library::open(&dir.join("library.sqlite"), Mode::ReadWrite).unwrap()
    }

    #[test]
    fn missing_library_and_bad_dirs() {
        let dir = temp("empty");
        let (p, d) = (Fixed(vec!["k"]), Recorder::default());
        let r = run(&opts(&dir, &p, &d));
        assert_eq!((r.code, r.checked_libraries), (exit::OK, 0), "nothing to check is not an error");
        let missing = dir.join("nope");
        assert_eq!(run(&opts(&missing, &p, &d)).code, exit::BAD_ARGS);
    }

    #[test]
    fn a_held_lease_means_another_check_is_running() {
        let dir = temp("lease");
        library(&dir);
        let mut s = NotifyState::open(&dir.join(STATE_FILE)).unwrap();
        assert!(s.acquire_lease("app:resident", 60_000, NOW).unwrap());
        let (p, d) = (Fixed(vec!["k"]), Recorder::default());
        let r = run(&opts(&dir, &p, &d));
        assert_eq!((r.code, r.delivered, r.reason), (exit::OK, 0, Some("another check is running")));
    }

    #[test]
    fn dry_run_claims_and_shows_nothing() {
        let dir = temp("dry");
        library(&dir);
        let (p, d) = (Fixed(vec!["k"]), Recorder::default());
        let mut o = opts(&dir, &p, &d);
        o.dry_run = true;
        assert_eq!(run(&o).delivered, 0);
        assert!(d.0.borrow().is_empty());
        let s = NotifyState::open(&dir.join(STATE_FILE)).unwrap();
        assert!(!s.is_claimed("default", "k", NOW).unwrap());
    }

    #[test]
    fn tampered_registry_cannot_point_elsewhere() {
        let dir = temp("registry");
        std::fs::write(
            dir.join("libraries.json"),
            r#"{"version":1,"active":"../../etc","libraries":[{"id":"../../etc","name":"x","createdAt":"0"}]}"#,
        )
        .unwrap();
        assert_eq!(
            list_libraries(&dir),
            vec![LibraryEntry { id: "default".into(), name: "My library".into(), dir: dir.clone() }]
        );
        std::fs::write(
            dir.join("libraries.json"),
            r#"{"version":1,"active":"work","libraries":[{"id":"work","name":"Work","createdAt":"0"}]}"#,
        )
        .unwrap();
        let l = list_libraries(&dir);
        assert_eq!(l.len(), 2);
        assert_eq!(l[1].dir, dir.join("libraries").join("work"));
    }
}
