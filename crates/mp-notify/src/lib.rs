//! `notify-state.sqlite`: notification runtime state shared by the app and the headless helper.
//! Port of `src/notifications/state/notify-state.ts` (claims, delivery outcomes, retries,
//! lease, meta). The schema is generated from TypeScript (`sql/state_v1.sql`), and the SQL
//! statements are the same, so either implementation can open and claim in the other's file.
//!
//! Exactly-once: a runner claims every dedupe key of a notification in one IMMEDIATE
//! transaction before showing anything. If any key is taken (by resident mode, the scheduled
//! helper or an overlapping run) the whole notification is abandoned. The UNIQUE
//! (library_id, dedupe_key) constraint is the last line of defense.
#![forbid(unsafe_code)]

use mp_core::error::{ErrorCode, UserSafeError};
use mp_core::time;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use std::path::Path;
use std::time::Duration;

pub const STATE_SCHEMA_VERSION: i64 = 1;
pub const MAX_ATTEMPTS: i64 = 3;
pub const RETRY_BACKOFF_MS: [i64; 3] = [5 * 60_000, 30 * 60_000, 2 * 3_600_000];
pub const DEFAULT_LIBRARY_ID: &str = "default";

const STATE_V1: &str = include_str!("../sql/state_v1.sql");

fn db_err(e: rusqlite::Error) -> UserSafeError {
    match &e {
        rusqlite::Error::SqliteFailure(f, _)
            if matches!(f.code, rusqlite::ErrorCode::DatabaseBusy | rusqlite::ErrorCode::DatabaseLocked) =>
        {
            UserSafeError::new(ErrorCode::FileLocked, "Notification state is busy.")
        }
        _ => UserSafeError::new(ErrorCode::Database, "Notification state could not be read or written."),
    }
}

/// One member of a planned notification (a digest claims several keys at once).
#[derive(Debug, Clone)]
pub struct Member {
    pub key: String,
    pub category: String,
    pub item_id: Option<String>,
    pub scheduled_for: String,
}

/// What the claim needs from a planned notification (`PlannedNotification` in TypeScript).
#[derive(Debug, Clone)]
pub struct Planned {
    pub key: String,
    pub category: String,
    /// "single" or "digest".
    pub kind: String,
    pub item_id: Option<String>,
    pub scheduled_for: String,
    /// Every key claimed together, including `key`.
    pub member_keys: Vec<String>,
    pub members: Vec<Member>,
}

impl Planned {
    pub fn single(key: &str, category: &str, item_id: Option<&str>, scheduled_for: &str) -> Planned {
        Planned {
            key: key.into(),
            category: category.into(),
            kind: "single".into(),
            item_id: item_id.map(str::to_string),
            scheduled_for: scheduled_for.into(),
            member_keys: vec![key.into()],
            members: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Claimable {
    Free,
    Retry,
    Taken,
}

pub struct NotifyState {
    pub conn: Connection,
}

impl NotifyState {
    /// Opens (creating/migrating) the state DB. Callers degrade to "notifications off" on error.
    pub fn open(path: &Path) -> Result<NotifyState, UserSafeError> {
        let conn = Connection::open(path).map_err(db_err)?;
        conn.busy_timeout(Duration::from_millis(5_000)).map_err(db_err)?;
        conn.pragma_update(None, "journal_mode", "WAL").map_err(db_err)?;
        conn.execute_batch("PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF;")
            .map_err(db_err)?;
        let mut s = NotifyState { conn };
        s.migrate()?;
        Ok(s)
    }

    fn migrate(&mut self) -> Result<(), UserSafeError> {
        self.conn
            .execute_batch(
                "CREATE TABLE IF NOT EXISTS state_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)",
            )
            .map_err(db_err)?;
        let cur: i64 = self
            .conn
            .query_row("SELECT coalesce(max(version), 0) FROM state_migrations", [], |r| r.get(0))
            .map_err(db_err)?;
        if cur > STATE_SCHEMA_VERSION {
            return Err(UserSafeError::new(
                ErrorCode::UnsupportedVersion,
                format!("notify-state schema v{cur} is newer than supported v{STATE_SCHEMA_VERSION}"),
            ));
        }
        if cur < 1 {
            let tx = self.conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(db_err)?;
            // Another process may have migrated between our read and the lock.
            let again: i64 = tx
                .query_row("SELECT coalesce(max(version), 0) FROM state_migrations", [], |r| r.get(0))
                .map_err(db_err)?;
            if again < 1 {
                tx.execute_batch(STATE_V1).map_err(db_err)?;
                tx.execute("INSERT INTO state_migrations (version, applied_at) VALUES (?1, ?2)", params![1, now_iso()])
                    .map_err(db_err)?;
            }
            tx.commit().map_err(db_err)?;
        }
        Ok(())
    }

    fn claimable(conn: &Connection, lib: &str, key: &str, now_iso: &str) -> Result<Claimable, UserSafeError> {
        let row: Option<(String, i64, Option<String>)> = conn
            .query_row(
                "SELECT outcome, attempts, next_retry_at FROM notification_log WHERE library_id = ?1 AND dedupe_key = ?2",
                params![lib, key],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(db_err)?;
        Ok(match row {
            None => Claimable::Free,
            Some((outcome, attempts, next)) => {
                if outcome == "failed" && attempts < MAX_ATTEMPTS && next.as_deref().unwrap_or("") <= now_iso {
                    Claimable::Retry
                } else {
                    Claimable::Taken
                }
            }
        })
    }

    pub fn is_claimed(&self, lib: &str, key: &str, now_iso: &str) -> Result<bool, UserSafeError> {
        Ok(Self::claimable(&self.conn, lib, key, now_iso)? == Claimable::Taken)
    }

    /// Atomically claims every key of `n`. Returns false (claiming nothing) if any key is taken.
    pub fn claim(&mut self, lib: &str, n: &Planned, mode: &str, now_iso: &str) -> Result<bool, UserSafeError> {
        let tx = self.conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(db_err)?;
        let mut states = Vec::with_capacity(n.member_keys.len());
        for k in &n.member_keys {
            states.push(Self::claimable(&tx, lib, k, now_iso)?);
        }
        if states.contains(&Claimable::Taken) {
            return Ok(false); // dropping the transaction rolls back (nothing was written)
        }
        for (key, state) in n.member_keys.iter().zip(&states) {
            let is_head = *key == n.key;
            let m = n.members.iter().find(|m| m.key == *key);
            let kind = if is_head { n.kind.as_str() } else { "member" };
            let outcome = if is_head { "claimed" } else { "coalesced" };
            let parent = if is_head { None } else { Some(n.key.as_str()) };
            if *state == Claimable::Retry {
                tx.execute(
                    "UPDATE notification_log SET outcome = ?1, kind = ?2, parent_key = ?3, claimed_at = ?4, attempts = attempts + 1,
               next_retry_at = NULL, reason = NULL, delivery_mode = ?5 WHERE library_id = ?6 AND dedupe_key = ?7",
                    params![outcome, kind, parent, now_iso, mode, lib, key],
                )
                .map_err(db_err)?;
            } else {
                let item = if is_head { n.item_id.clone() } else { m.and_then(|m| m.item_id.clone()) };
                tx.execute(
                    "INSERT INTO notification_log (library_id, category, dedupe_key, parent_key, item_id, kind, planned_for, claimed_at, outcome, delivery_mode)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                    params![
                        lib,
                        m.map(|m| m.category.as_str()).unwrap_or(&n.category),
                        key,
                        parent,
                        item,
                        kind,
                        if is_head { n.scheduled_for.as_str() } else { m.map(|m| m.scheduled_for.as_str()).unwrap_or(&n.scheduled_for) },
                        now_iso,
                        outcome,
                        mode
                    ],
                )
                .map_err(db_err)?;
            }
        }
        tx.commit().map_err(db_err)?;
        Ok(true)
    }

    pub fn mark_delivered(&self, lib: &str, key: &str, adapter: &str, now_iso: &str) -> Result<(), UserSafeError> {
        self.conn
            .execute(
                "UPDATE notification_log SET outcome = 'delivered', delivered_at = ?1, adapter = ?2, reason = NULL WHERE library_id = ?3 AND dedupe_key = ?4",
                params![now_iso, adapter, lib, key],
            )
            .map_err(db_err)?;
        Ok(())
    }

    /// Records a failed delivery; members of a failed digest become retryable too.
    pub fn mark_failed(
        &mut self,
        lib: &str,
        key: &str,
        reason: &str,
        adapter: &str,
        now_iso: &str,
        unsupported: bool,
    ) -> Result<(), UserSafeError> {
        let tx = self.conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(db_err)?;
        let attempts: i64 = tx
            .query_row(
                "SELECT attempts FROM notification_log WHERE library_id = ?1 AND dedupe_key = ?2",
                params![lib, key],
                |r| r.get(0),
            )
            .optional()
            .map_err(db_err)?
            .unwrap_or(1);
        let idx = (attempts - 1).clamp(0, RETRY_BACKOFF_MS.len() as i64 - 1) as usize;
        let next = time::add_millis(now_iso, RETRY_BACKOFF_MS[idx])
            .ok_or_else(|| UserSafeError::new(ErrorCode::Validation, "Invalid time."))?;
        let outcome = if unsupported { "unsupported" } else { "failed" };
        tx.execute(
            "UPDATE notification_log SET outcome = ?1, reason = ?2, adapter = ?3, next_retry_at = ?4 WHERE library_id = ?5 AND dedupe_key = ?6",
            params![outcome, safe_reason(reason), adapter, next, lib, key],
        )
        .map_err(db_err)?;
        tx.execute(
            "UPDATE notification_log SET outcome = ?1, reason = ?2, next_retry_at = ?3 WHERE library_id = ?4 AND parent_key = ?5 AND outcome = 'coalesced'",
            params![outcome, "part of a failed digest", next, lib, key],
        )
        .map_err(db_err)?;
        tx.commit().map_err(db_err)
    }

    /// Single holder at a time (no overlapping checks); expired leases can be taken over.
    pub fn acquire_lease(&mut self, holder: &str, ttl_ms: i64, now_iso: &str) -> Result<bool, UserSafeError> {
        let exp = time::add_millis(now_iso, ttl_ms)
            .ok_or_else(|| UserSafeError::new(ErrorCode::Validation, "Invalid time."))?;
        let tx = self.conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(db_err)?;
        let row: Option<(String, String)> = tx
            .query_row("SELECT holder, expires_at FROM helper_lease WHERE id = 1", [], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()
            .map_err(db_err)?;
        if let Some((h, e)) = row {
            if e.as_str() > now_iso && h != holder {
                return Ok(false);
            }
        }
        tx.execute(
            "INSERT INTO helper_lease (id, holder, expires_at) VALUES (1, ?1, ?2) ON CONFLICT(id) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at",
            params![holder, exp],
        )
        .map_err(db_err)?;
        tx.commit().map_err(db_err)?;
        Ok(true)
    }

    pub fn release_lease(&self, holder: &str) -> Result<(), UserSafeError> {
        self.conn.execute("DELETE FROM helper_lease WHERE id = 1 AND holder = ?1", params![holder]).map_err(db_err)?;
        Ok(())
    }

    pub fn get_meta(&self, key: &str) -> Result<Option<String>, UserSafeError> {
        self.conn
            .query_row("SELECT value FROM meta WHERE key = ?1", params![key], |r| r.get(0))
            .optional()
            .map_err(db_err)
    }

    pub fn set_meta(&self, key: &str, value: &str) -> Result<(), UserSafeError> {
        self.conn
            .execute(
                "INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )
            .map_err(db_err)?;
        Ok(())
    }

    /// Delivered single/digest notifications since `since_iso` (for caps).
    pub fn delivered_since(&self, lib: &str, since_iso: &str) -> Result<i64, UserSafeError> {
        self.conn
            .query_row(
                "SELECT count(*) FROM notification_log WHERE library_id = ?1 AND outcome = 'delivered' AND kind IN ('single', 'digest') AND delivered_at >= ?2",
                params![lib, since_iso],
                |r| r.get(0),
            )
            .map_err(db_err)
    }
}

/// `reason.replace(/[^\w .:,()'/-]/g, '').slice(0, 200)`: plain, short, no paths or markup.
pub fn safe_reason(reason: &str) -> String {
    reason
        .chars()
        .filter(|c| {
            c.is_ascii_alphanumeric() || matches!(c, '_' | ' ' | '.' | ':' | ',' | '(' | ')' | '\'' | '/' | '-')
        })
        .take(200)
        .collect()
}

pub fn now_iso() -> String {
    let d = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
    time::iso_from_millis(d.as_millis() as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("mp-notify-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.join("notify-state.sqlite")
    }

    const T0: &str = "2026-12-13T09:00:00.000Z";

    #[test]
    fn claims_once_and_abandons_digests_with_a_taken_member() {
        let mut s = NotifyState::open(&temp("claim")).unwrap();
        let a = Planned::single("rem:a:2026-12-13", "reminder", Some("a"), T0);
        assert!(s.claim("default", &a, "helper", T0).unwrap());
        assert!(!s.claim("default", &a, "app", T0).unwrap(), "second claim of the same key");
        assert!(s.is_claimed("default", &a.key, T0).unwrap());
        // Another library id is independent.
        assert!(s.claim("other", &a, "app", T0).unwrap());

        let digest = Planned {
            key: "digest:2026-12-13".into(),
            category: "digest".into(),
            kind: "digest".into(),
            item_id: None,
            scheduled_for: T0.into(),
            member_keys: vec!["digest:2026-12-13".into(), "rem:b:2026-12-13".into(), a.key.clone()],
            members: vec![],
        };
        assert!(!s.claim("default", &digest, "app", T0).unwrap());
        let n: i64 = s
            .conn
            .query_row("SELECT count(*) FROM notification_log WHERE library_id='default'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 1, "an abandoned digest claims nothing");
    }

    #[test]
    fn failed_deliveries_retry_with_backoff_at_most_three_times() {
        let mut s = NotifyState::open(&temp("retry")).unwrap();
        let n = Planned::single("k", "reminder", None, T0);
        assert!(s.claim("default", &n, "app", T0).unwrap());
        s.mark_failed("default", "k", "toast failed: C:\\Users\\x <b>", "windows", T0, false).unwrap();
        let reason: String = s.conn.query_row("SELECT reason FROM notification_log", [], |r| r.get(0)).unwrap();
        assert_eq!(reason, "toast failed: C:Usersx b", "no backslash paths or markup survive");
        assert!(!s.claim("default", &n, "app", "2026-12-13T09:04:59.999Z").unwrap(), "before backoff");
        assert!(s.claim("default", &n, "app", "2026-12-13T09:05:00.000Z").unwrap(), "after 5 min");
        s.mark_failed("default", "k", "again", "windows", "2026-12-13T09:05:00.000Z", false).unwrap();
        assert!(s.claim("default", &n, "app", "2026-12-13T09:35:00.000Z").unwrap(), "after 30 min");
        s.mark_failed("default", "k", "again", "windows", "2026-12-13T09:35:00.000Z", false).unwrap();
        assert!(!s.claim("default", &n, "app", "2026-12-14T09:00:00.000Z").unwrap(), "three attempts max");
    }

    #[test]
    fn lease_excludes_overlapping_runs_until_it_expires() {
        let mut s = NotifyState::open(&temp("lease")).unwrap();
        assert!(s.acquire_lease("helper-1", 60_000, T0).unwrap());
        assert!(!s.acquire_lease("app", 60_000, "2026-12-13T09:00:30.000Z").unwrap());
        assert!(s.acquire_lease("helper-1", 60_000, "2026-12-13T09:00:30.000Z").unwrap(), "renewal");
        assert!(s.acquire_lease("app", 60_000, "2026-12-13T09:01:31.000Z").unwrap(), "expired");
        s.release_lease("app").unwrap();
        assert!(s.acquire_lease("helper-2", 60_000, "2026-12-13T09:01:32.000Z").unwrap());
    }

    #[test]
    fn refuses_a_newer_state_schema() {
        let p = temp("newer");
        drop(NotifyState::open(&p).unwrap());
        let c = Connection::open(&p).unwrap();
        c.execute("INSERT INTO state_migrations VALUES (2, 'x')", []).unwrap();
        drop(c);
        assert_eq!(NotifyState::open(&p).err().expect("refused").code, ErrorCode::UnsupportedVersion);
    }

    #[test]
    fn meta_and_caps() {
        let mut s = NotifyState::open(&temp("meta")).unwrap();
        assert_eq!(s.get_meta("x").unwrap(), None);
        s.set_meta("x", "1").unwrap();
        s.set_meta("x", "2").unwrap();
        assert_eq!(s.get_meta("x").unwrap().as_deref(), Some("2"));
        let n = Planned::single("k", "reminder", None, T0);
        s.claim("default", &n, "app", T0).unwrap();
        s.mark_delivered("default", "k", "linux", T0).unwrap();
        assert_eq!(s.delivered_since("default", "2026-12-13T00:00:00.000Z").unwrap(), 1);
        assert_eq!(s.delivered_since("default", "2026-12-14T00:00:00.000Z").unwrap(), 0);
    }
}
