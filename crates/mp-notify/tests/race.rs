//! Exactly-once under real concurrency: several OS processes (the app and helpers racing)
//! claim the same dedupe keys in the same notify-state.sqlite. Every key must be claimed by
//! exactly one process. The test binary re-launches itself as the competing processes.

use mp_notify::{NotifyState, Planned};
use std::process::Command;

const KEYS: usize = 300;
const PROCS: usize = 6;
const NOW: &str = "2026-12-13T09:00:00.000Z";

/// Child entry point: does nothing unless launched by `processes_never_double_claim`.
#[test]
fn race_child_entry() {
    let (Ok(db), Ok(id)) = (std::env::var("MP_RACE_DB"), std::env::var("MP_RACE_ID")) else { return };
    let mut s = NotifyState::open(std::path::Path::new(&db)).expect("open state");
    let mut won = 0;
    for k in 0..KEYS {
        // Interleave the order per process so collisions happen throughout.
        let k = if id.ends_with(['1', '3', '5']) { KEYS - 1 - k } else { k };
        let n = Planned::single(&format!("rem:{k}:2026-12-13"), "reminder", None, NOW);
        loop {
            match s.claim("default", &n, &format!("proc-{id}"), NOW) {
                Ok(true) => {
                    won += 1;
                    break;
                }
                Ok(false) => break,
                Err(e) if e.code == mp_core::error::ErrorCode::FileLocked => continue, // busy beyond timeout: retry
                Err(e) => panic!("claim failed: {e:?}"),
            }
        }
    }
    println!("RACE-WON {won}");
}

#[test]
fn processes_never_double_claim() {
    let dir = std::env::temp_dir().join(format!("mp-notify-race-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let db = dir.join("notify-state.sqlite");
    drop(NotifyState::open(&db).unwrap()); // create the schema once

    let exe = std::env::current_exe().unwrap();
    let children: Vec<_> = (0..PROCS)
        .map(|i| {
            Command::new(&exe)
                .args(["race_child_entry", "--exact", "--nocapture", "--test-threads=1"])
                .env("MP_RACE_DB", &db)
                .env("MP_RACE_ID", i.to_string())
                .stdout(std::process::Stdio::piped())
                .spawn()
                .expect("spawn competing process")
        })
        .collect();
    let mut total = 0;
    for c in children {
        let out = c.wait_with_output().unwrap();
        assert!(out.status.success(), "child failed: {}", String::from_utf8_lossy(&out.stdout));
        let text = String::from_utf8_lossy(&out.stdout);
        let won: usize = text
            .lines()
            // libtest may print "test race_child_entry ... " on the same line.
            .find_map(|l| l.split_once("RACE-WON ").and_then(|(_, n)| n.trim().parse().ok()))
            .unwrap_or_else(|| panic!("child did not report its claims; stdout:\n{text}"));
        total += won;
    }
    assert_eq!(total, KEYS, "every key claimed exactly once across {PROCS} processes");

    let s = NotifyState::open(&db).unwrap();
    let rows: i64 = s.conn.query_row("SELECT count(*) FROM notification_log", [], |r| r.get(0)).unwrap();
    let distinct: i64 =
        s.conn.query_row("SELECT count(DISTINCT dedupe_key) FROM notification_log", [], |r| r.get(0)).unwrap();
    assert_eq!((rows, distinct), (KEYS as i64, KEYS as i64));
    let winners: i64 =
        s.conn.query_row("SELECT count(DISTINCT delivery_mode) FROM notification_log", [], |r| r.get(0)).unwrap();
    println!("race: {KEYS} keys, {PROCS} processes, {winners} distinct winners, no double claims");
}
