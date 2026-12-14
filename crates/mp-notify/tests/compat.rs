//! notify-state.sqlite written by TypeScript is read by Rust, and claims are exclusive across
//! the two implementations. Ignored by default; run with `npm run test:compat`.

use mp_notify::{NotifyState, Planned};
use std::path::PathBuf;

#[test]
#[ignore = "needs Node-built fixtures: npm run test:compat"]
fn claims_are_exclusive_across_typescript_and_rust() {
    let dir = std::env::var("MP_COMPAT_DIR")
        .ok()
        .filter(|p| !p.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../target/compat"));
    let now = "2026-12-13T09:00:00.000Z";
    let mut s = NotifyState::open(&dir.join("notify-state.sqlite")).expect("open TypeScript-created state");
    assert!(s.is_claimed("default", "ts:claimed", now).unwrap());
    assert!(!s.claim("default", &Planned::single("ts:claimed", "reminder", None, now), "helper", now).unwrap());
    assert!(s.claim("default", &Planned::single("rust:claimed", "reminder", None, now), "helper", now).unwrap());
    s.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)").unwrap();
    println!("compat: TypeScript claim honored by Rust; Rust claimed rust:claimed");
}
