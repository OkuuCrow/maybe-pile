//! Maybe Pile library database (`library.sqlite`), port of `src/db/connection.ts` and
//! `src/db/migrate.ts`.
//!
//! - Same connection settings: WAL, synchronous=NORMAL, foreign keys on, busy timeout 5 s,
//!   `trusted_schema = OFF`.
//! - Same migrations, byte for byte: `migrations/*.sql` are generated from the TypeScript
//!   sources (`npm run rust:data`) and verified against the recorded SHA-256 checksums, so a
//!   library migrated by either build is accepted by the other.
//! - Same rules: ordered and contiguous, one transaction per migration, a newer schema is
//!   refused (never downgraded), an edited released migration is refused, an optional
//!   `before_migrate` hook takes the pre-migration backup.
#![forbid(unsafe_code)]

use mp_core::error::{ErrorCode, UserSafeError};
use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::OnceLock;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct Migration {
    pub version: u32,
    pub name: String,
    pub sql: &'static str,
    pub checksum: String,
    pub foreign_keys_off: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ManifestEntry {
    version: u32,
    name: String,
    file: String,
    checksum: String,
    foreign_keys_off: bool,
}

/// The SQL files, embedded. A migration added in TypeScript shows up in the manifest first;
/// `tests::embedded_matches_manifest` then fails until it is listed here too.
const SQL: &[(&str, &str)] = &[
    ("0001_core.sql", include_str!("../migrations/0001_core.sql")),
    ("0002_search_and_audit.sql", include_str!("../migrations/0002_search_and_audit.sql")),
    ("0003_up_next_and_ids.sql", include_str!("../migrations/0003_up_next_and_ids.sql")),
    ("0004_feature_pack.sql", include_str!("../migrations/0004_feature_pack.sql")),
    ("0005_expansion_two.sql", include_str!("../migrations/0005_expansion_two.sql")),
    ("0006_sync.sql", include_str!("../migrations/0006_sync.sql")),
    ("0007_notifications_pack.sql", include_str!("../migrations/0007_notifications_pack.sql")),
    ("0008_polish_pack.sql", include_str!("../migrations/0008_polish_pack.sql")),
    ("0009_tracking_pack.sql", include_str!("../migrations/0009_tracking_pack.sql")),
];

const MANIFEST: &str = include_str!("../migrations/manifest.json");

/// All migrations in order. Panics only if the generated files are inconsistent, which the
/// unit tests catch at build time.
pub fn migrations() -> &'static [Migration] {
    static M: OnceLock<Vec<Migration>> = OnceLock::new();
    M.get_or_init(|| {
        let manifest: Vec<ManifestEntry> = serde_json::from_str(MANIFEST).expect("manifest.json");
        manifest
            .into_iter()
            .map(|e| {
                let sql =
                    SQL.iter().find(|(f, _)| *f == e.file).map(|(_, s)| *s).unwrap_or_else(|| {
                        panic!("migration {} is in manifest.json but not embedded in mp-db", e.file)
                    });
                Migration {
                    version: e.version,
                    name: e.name,
                    sql,
                    checksum: e.checksum,
                    foreign_keys_off: e.foreign_keys_off,
                }
            })
            .collect()
    })
}

pub fn latest_schema_version() -> u32 {
    migrations().len() as u32
}

/// SHA-256 of the SQL with CRLF normalized, as `checksum()` in TypeScript.
pub fn checksum(sql: &str) -> String {
    let digest = Sha256::digest(sql.replace("\r\n", "\n").as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn db_err(e: rusqlite::Error) -> UserSafeError {
    let (code, message) = match &e {
        rusqlite::Error::SqliteFailure(f, _) => match f.code {
            rusqlite::ErrorCode::DatabaseBusy | rusqlite::ErrorCode::DatabaseLocked => {
                (ErrorCode::FileLocked, "The library is in use by another program.")
            }
            rusqlite::ErrorCode::DiskFull => (ErrorCode::DiskFull, "The disk is full."),
            rusqlite::ErrorCode::NotADatabase | rusqlite::ErrorCode::DatabaseCorrupt => {
                (ErrorCode::Corrupt, "The library file is damaged or is not a Maybe Pile library.")
            }
            rusqlite::ErrorCode::PermissionDenied | rusqlite::ErrorCode::ReadOnly => {
                (ErrorCode::Permission, "Maybe Pile is not allowed to write to the library.")
            }
            rusqlite::ErrorCode::CannotOpen => (ErrorCode::Io, "The library could not be opened."),
            _ => (ErrorCode::Database, "A database error occurred."),
        },
        _ => (ErrorCode::Database, "A database error occurred."),
    };
    UserSafeError::new(code, message)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    ReadWrite,
    /// For the reminder helper and inspection: never writes, never migrates.
    ReadOnly,
}

/// A library connection with the app's settings applied.
pub struct Library {
    pub conn: Connection,
    pub mode: Mode,
}

impl Library {
    pub fn open(path: &Path, mode: Mode) -> Result<Library, UserSafeError> {
        let flags = match mode {
            Mode::ReadWrite => OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE,
            Mode::ReadOnly => OpenFlags::SQLITE_OPEN_READ_ONLY,
        } | OpenFlags::SQLITE_OPEN_NO_MUTEX
            | OpenFlags::SQLITE_OPEN_URI;
        let conn = Connection::open_with_flags(path, flags).map_err(db_err)?;
        conn.busy_timeout(Duration::from_millis(5_000)).map_err(db_err)?;
        if mode == Mode::ReadWrite {
            conn.pragma_update(None, "journal_mode", "WAL").map_err(db_err)?;
        }
        conn.execute_batch("PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF;")
            .map_err(db_err)?;
        // Touch the schema so "not a database" fails here, not on first use.
        conn.query_row("SELECT count(*) FROM sqlite_master", [], |r| r.get::<_, i64>(0)).map_err(db_err)?;
        Ok(Library { conn, mode })
    }

    /// Highest applied migration (0 for a new file).
    pub fn schema_version(&self) -> Result<u32, UserSafeError> {
        schema_version(&self.conn)
    }

    /// Empty when `PRAGMA integrity_check` reports ok.
    pub fn integrity_check(&self, quick: bool) -> Result<Vec<String>, UserSafeError> {
        let sql = if quick { "PRAGMA quick_check" } else { "PRAGMA integrity_check" };
        let mut stmt = self.conn.prepare(sql).map_err(db_err)?;
        let msgs: Vec<String> =
            stmt.query_map([], |r| r.get::<_, String>(0)).map_err(db_err)?.collect::<Result<_, _>>().map_err(db_err)?;
        Ok(if msgs.len() == 1 && msgs[0] == "ok" { Vec::new() } else { msgs })
    }

    pub fn foreign_key_violations(&self) -> Result<usize, UserSafeError> {
        let mut stmt = self.conn.prepare("PRAGMA foreign_key_check").map_err(db_err)?;
        let n = stmt.query_map([], |_| Ok(())).map_err(db_err)?.count();
        Ok(n)
    }

    pub fn sqlite_version(&self) -> String {
        self.conn.query_row("SELECT sqlite_version()", [], |r| r.get(0)).unwrap_or_else(|_| "unknown".into())
    }

    /// Schema objects (type, name, normalized SQL) for compatibility comparisons.
    pub fn schema_dump(&self) -> Result<Vec<(String, String, String)>, UserSafeError> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT type, name, coalesce(sql, '') FROM sqlite_master \
                 WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, String>(2)?.replace("\r\n", "\n"))))
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        Ok(rows)
    }
}

pub fn schema_version(conn: &Connection) -> Result<u32, UserSafeError> {
    let exists: i64 = conn
        .query_row("SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'", [], |r| {
            r.get(0)
        })
        .map_err(db_err)?;
    if exists == 0 {
        return Ok(0);
    }
    let v: Option<i64> =
        conn.query_row("SELECT max(version) FROM schema_migrations", [], |r| r.get(0)).map_err(db_err)?;
    Ok(v.unwrap_or(0) as u32)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MigrateResult {
    pub from: u32,
    pub to: u32,
    pub applied: Vec<u32>,
}

#[derive(Default)]
pub struct MigrateOptions<'a> {
    /// Called once before the first pending migration with (from, to): take the backup here.
    pub before_migrate: Option<&'a mut dyn FnMut(u32, u32) -> Result<(), UserSafeError>>,
    /// Test hook: fail inside the transaction of this version to prove rollback.
    pub fail_at_version: Option<u32>,
    /// Injected clock: ISO timestamp recorded in `schema_migrations.applied_at`.
    pub now: Option<String>,
}

pub fn migrate(lib: &mut Library, mut opts: MigrateOptions<'_>) -> Result<MigrateResult, UserSafeError> {
    if lib.mode == Mode::ReadOnly {
        return Err(UserSafeError::new(ErrorCode::ReadOnly, "The library is open read-only."));
    }
    let all = migrations();
    for (i, m) in all.iter().enumerate() {
        if m.version as usize != i + 1 {
            return Err(UserSafeError::new(ErrorCode::Internal, "Migrations are not contiguous."));
        }
    }
    let latest = all.len() as u32;
    let conn = &mut lib.conn;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    checksum TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )",
    )
    .map_err(db_err)?;

    let applied: Vec<(u32, String)> = {
        let mut stmt =
            conn.prepare("SELECT version, checksum FROM schema_migrations ORDER BY version").map_err(db_err)?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(db_err)?;
        rows.collect::<Result<_, _>>().map_err(db_err)?
    };
    let from = applied.last().map(|(v, _)| *v).unwrap_or(0);
    if from > latest {
        return Err(UserSafeError::new(
            ErrorCode::UnsupportedVersion,
            format!(
                "This library was created by a newer version of Maybe Pile (schema v{from}; this app supports up to v{latest})."
            ),
        )
        .with_recovery("Install the latest version of Maybe Pile, or open the library read-only."));
    }
    for (v, sum) in &applied {
        if let Some(m) = all.get((*v as usize).wrapping_sub(1)) {
            if checksum(m.sql) != *sum {
                return Err(UserSafeError::new(
                    ErrorCode::Corrupt,
                    format!("Migration v{v} does not match the version that was applied to this library."),
                )
                .with_recovery("Restore the pre-migration backup from the backups folder. See docs/migrations.md."));
            }
        }
    }
    let pending: Vec<&Migration> = all.iter().filter(|m| m.version > from).collect();
    if pending.is_empty() {
        return Ok(MigrateResult { from, to: from, applied: Vec::new() });
    }
    if let Some(hook) = opts.before_migrate.as_mut() {
        hook(from, latest)?;
    }
    let now = opts.now.clone().unwrap_or_else(now_iso);
    let mut done = Vec::new();
    for m in pending {
        if m.foreign_keys_off {
            conn.execute_batch("PRAGMA foreign_keys = OFF").map_err(db_err)?;
        }
        let result = (|| -> Result<(), UserSafeError> {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(db_err)?;
            tx.execute_batch(m.sql).map_err(db_err)?;
            if m.foreign_keys_off {
                let violations = tx
                    .prepare("PRAGMA foreign_key_check")
                    .map_err(db_err)?
                    .query_map([], |_| Ok(()))
                    .map_err(db_err)?
                    .count();
                if violations > 0 {
                    return Err(UserSafeError::new(
                        ErrorCode::Corrupt,
                        format!("Migration v{} left {violations} foreign-key violation(s).", m.version),
                    ));
                }
            }
            if opts.fail_at_version == Some(m.version) {
                return Err(UserSafeError::new(
                    ErrorCode::Internal,
                    format!("Injected migration failure at v{}", m.version),
                ));
            }
            tx.execute(
                "INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![m.version, m.name, checksum(m.sql), now],
            )
            .map_err(db_err)?;
            tx.execute_batch(&format!("PRAGMA user_version = {}", m.version)).map_err(db_err)?;
            tx.commit().map_err(db_err)
        })();
        if m.foreign_keys_off {
            conn.execute_batch("PRAGMA foreign_keys = ON").map_err(db_err)?;
        }
        result?;
        done.push(m.version);
    }
    Ok(MigrateResult { from, to: latest, applied: done })
}

/// The current time as an ISO-8601 UTC string with milliseconds (like `Date#toISOString`).
pub fn now_iso() -> String {
    let d = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
    mp_core::time::iso_from_millis(d.as_millis() as i64)
}

/// Item count by media type, used by compatibility tests and the helper's sanity check.
pub fn item_count(lib: &Library) -> Result<i64, UserSafeError> {
    lib.conn
        .query_row("SELECT count(*) FROM items", [], |r| r.get(0))
        .optional()
        .map_err(db_err)
        .map(|v| v.unwrap_or(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("mp-db-test-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.join("library.sqlite")
    }

    #[test]
    fn embedded_matches_manifest() {
        let manifest: Vec<ManifestEntry> = serde_json::from_str(MANIFEST).unwrap();
        assert_eq!(manifest.len(), SQL.len(), "embed every migration listed in manifest.json");
        for (m, e) in migrations().iter().zip(&manifest) {
            assert_eq!(checksum(m.sql), e.checksum, "checksum of {}", e.file);
        }
        assert_eq!(latest_schema_version(), 9);
    }

    #[test]
    fn migrates_fresh_and_is_idempotent() {
        let p = temp("fresh");
        let mut lib = Library::open(&p, Mode::ReadWrite).unwrap();
        let r = migrate(&mut lib, MigrateOptions::default()).unwrap();
        assert_eq!((r.from, r.to, r.applied.len()), (0, 9, 9));
        assert_eq!(lib.schema_version().unwrap(), 9);
        assert!(lib.integrity_check(false).unwrap().is_empty());
        let again = migrate(&mut lib, MigrateOptions::default()).unwrap();
        assert!(again.applied.is_empty());
        // FTS5 is available (the search index needs it).
        let fts: i64 =
            lib.conn.query_row("SELECT count(*) FROM sqlite_master WHERE sql LIKE '%fts5%'", [], |r| r.get(0)).unwrap();
        assert!(fts > 0);
    }

    #[test]
    fn backup_hook_runs_once_before_pending_migrations() {
        let p = temp("hook");
        let mut lib = Library::open(&p, Mode::ReadWrite).unwrap();
        let mut calls = Vec::new();
        let mut hook = |from: u32, to: u32| {
            calls.push((from, to));
            Ok(())
        };
        migrate(&mut lib, MigrateOptions { before_migrate: Some(&mut hook), ..Default::default() }).unwrap();
        assert_eq!(calls, vec![(0, 9)]);
    }

    #[test]
    fn failure_rolls_back_to_the_previous_version() {
        let p = temp("rollback");
        let mut lib = Library::open(&p, Mode::ReadWrite).unwrap();
        let e = migrate(&mut lib, MigrateOptions { fail_at_version: Some(5), ..Default::default() }).unwrap_err();
        assert_eq!(e.code, ErrorCode::Internal);
        assert_eq!(lib.schema_version().unwrap(), 4);
        let user_version: i64 = lib.conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(user_version, 4);
        let r = migrate(&mut lib, MigrateOptions::default()).unwrap();
        assert_eq!(r.applied, vec![5, 6, 7, 8, 9]);
    }

    #[test]
    fn refuses_a_newer_schema_and_tampered_migrations() {
        let p = temp("newer");
        let mut lib = Library::open(&p, Mode::ReadWrite).unwrap();
        migrate(&mut lib, MigrateOptions::default()).unwrap();
        lib.conn
            .execute("INSERT INTO schema_migrations VALUES (10, 'future', 'x', '2030-01-01T00:00:00.000Z')", [])
            .unwrap();
        let e = migrate(&mut lib, MigrateOptions::default()).unwrap_err();
        assert_eq!(e.code, ErrorCode::UnsupportedVersion);
        assert!(e.message.contains("schema v10"));
        lib.conn.execute("DELETE FROM schema_migrations WHERE version = 10", []).unwrap();
        lib.conn.execute("UPDATE schema_migrations SET checksum = 'tampered' WHERE version = 3", []).unwrap();
        assert_eq!(migrate(&mut lib, MigrateOptions::default()).unwrap_err().code, ErrorCode::Corrupt);
    }

    #[test]
    fn read_only_never_writes_or_migrates() {
        let p = temp("ro");
        {
            let mut lib = Library::open(&p, Mode::ReadWrite).unwrap();
            migrate(&mut lib, MigrateOptions::default()).unwrap();
        }
        let mut ro = Library::open(&p, Mode::ReadOnly).unwrap();
        assert_eq!(ro.schema_version().unwrap(), 9);
        assert_eq!(migrate(&mut ro, MigrateOptions::default()).unwrap_err().code, ErrorCode::ReadOnly);
        assert!(ro.conn.execute("DELETE FROM settings", []).is_err());
    }

    #[test]
    fn hostile_files_are_refused_with_safe_errors() {
        let dir = temp("hostile");
        std::fs::write(&dir, b"this is not a database at all, just text that is long enough").unwrap();
        let e = Library::open(&dir, Mode::ReadOnly).err().expect("refused");
        assert_eq!(e.code, ErrorCode::Corrupt);
        assert!(!e.message.contains(std::path::MAIN_SEPARATOR), "no paths in messages");
        let missing = dir.with_file_name("missing.sqlite");
        assert_eq!(Library::open(&missing, Mode::ReadOnly).err().expect("refused").code, ErrorCode::Io);
    }
}
