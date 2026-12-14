//! Data-location rules, identical to `src/main/portable.ts` (docs/backup-and-transfer.md):
//!
//! 1. `MAYBEPILE_USER_DATA` wins (tests and advanced users).
//! 2. Portable (`PORTABLE_EXECUTABLE_DIR`, or a `portable.flag` file next to the executable) →
//!    `<exe dir>/MaybePileData/`; if that is not writable → `<appData>/MaybePile-Portable/`
//!    with a visible notice. A portable copy never shares the installed copy's data.
//! 3. Installed → `<appData>/MaybePile/` (%APPDATA%\MaybePile, ~/Library/Application
//!    Support/MaybePile, ~/.config/MaybePile).
//!
//! `appData` is Electron's `app.getPath('appData')`, which is the platform config dir
//! (Tauri's `config_dir()`), so existing installs are found by the Tauri build.

use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DataLocation {
    pub dir: PathBuf,
    pub portable: bool,
    pub notice: Option<&'static str>,
}

pub const PORTABLE_READ_ONLY_NOTICE: &str = "The folder next to the portable app is read-only, so your portable library is stored in your user profile (MaybePile-Portable) instead.";

pub fn resolve_data_location(
    env: &dyn Fn(&str) -> Option<String>,
    app_data_dir: &Path,
    exe_dir: &Path,
    exists: &dyn Fn(&Path) -> bool,
    is_writable_dir: &dyn Fn(&Path) -> bool,
) -> DataLocation {
    if let Some(o) = env("MAYBEPILE_USER_DATA").filter(|s| !s.is_empty()) {
        return DataLocation { dir: PathBuf::from(o), portable: false, notice: None };
    }
    let portable_base = env("PORTABLE_EXECUTABLE_DIR")
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .or_else(|| exists(&exe_dir.join("portable.flag")).then(|| exe_dir.to_path_buf()));
    if let Some(base) = portable_base {
        let target = base.join("MaybePileData");
        if is_writable_dir(&target) {
            return DataLocation { dir: target, portable: true, notice: None };
        }
        return DataLocation {
            dir: app_data_dir.join("MaybePile-Portable"),
            portable: true,
            notice: Some(PORTABLE_READ_ONLY_NOTICE),
        };
    }
    DataLocation { dir: app_data_dir.join("MaybePile"), portable: false, notice: None }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn env_of(pairs: &'static [(&'static str, &'static str)]) -> impl Fn(&str) -> Option<String> {
        move |k| pairs.iter().find(|(n, _)| *n == k).map(|(_, v)| v.to_string())
    }

    #[test]
    fn same_rules_as_electron() {
        let app = Path::new("/home/u/.config");
        let exe = Path::new("/opt/mp");
        let no = |_: &Path| false;
        let yes = |_: &Path| true;
        assert_eq!(resolve_data_location(&env_of(&[]), app, exe, &no, &yes).dir, app.join("MaybePile"));
        let o = resolve_data_location(&env_of(&[("MAYBEPILE_USER_DATA", "/tmp/x")]), app, exe, &yes, &yes);
        assert_eq!((o.dir, o.portable), (PathBuf::from("/tmp/x"), false));
        let p = resolve_data_location(&env_of(&[]), app, exe, &|p: &Path| p.ends_with("portable.flag"), &yes);
        assert_eq!((p.dir, p.portable, p.notice), (exe.join("MaybePileData"), true, None));
        let ro = resolve_data_location(&env_of(&[("PORTABLE_EXECUTABLE_DIR", "/media/usb")]), app, exe, &no, &no);
        assert_eq!(ro.dir, app.join("MaybePile-Portable"));
        assert_eq!(ro.notice, Some(PORTABLE_READ_ONLY_NOTICE));
    }
}
