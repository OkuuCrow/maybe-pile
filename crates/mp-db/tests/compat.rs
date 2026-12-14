//! Library compatibility, TypeScript ↔ Rust (Part 3 §4). Ignored by default because the
//! fixtures are built by Node first; run with `npm run test:compat`.
//!
//! 1. Libraries created by the TypeScript app (empty, typical, 10,000 items) open in Rust,
//!    read-only and read-write: integrity ok, schema v9, checksums accepted (nothing pending),
//!    the schema is identical to a library migrated by Rust, and every table's row count
//!    matches what TypeScript wrote.
//! 2. Rust writes target/compat/rust-created.sqlite; `compat-fixtures.ts check-rust` then
//!    opens it with the TypeScript migrator and services.

use mp_db::{migrate, Library, MigrateOptions, Mode};
use serde_json::Value;
use std::path::PathBuf;

fn compat_dir() -> PathBuf {
    std::env::var("MP_COMPAT_DIR")
        .ok()
        .filter(|p| !p.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../target/compat"))
}

fn rust_fresh_schema(dir: &std::path::Path) -> Vec<(String, String, String)> {
    let p = dir.join("rust-fresh.sqlite");
    let _ = std::fs::remove_file(&p);
    let mut lib = Library::open(&p, Mode::ReadWrite).unwrap();
    migrate(&mut lib, MigrateOptions::default()).unwrap();
    let d = lib.schema_dump().unwrap();
    drop(lib);
    let _ = std::fs::remove_file(&p);
    d
}

#[test]
#[ignore = "needs Node-built fixtures: npm run test:compat"]
fn typescript_libraries_open_in_rust_and_rust_libraries_are_valid_for_typescript() {
    let dir = compat_dir();
    let manifest: Value = serde_json::from_str(
        &std::fs::read_to_string(dir.join("manifest.json"))
            .unwrap_or_else(|e| panic!("{}: {e}. Run `npm run test:compat`.", dir.display())),
    )
    .unwrap();
    let rust_schema = rust_fresh_schema(&dir);
    let fixtures = manifest["fixtures"].as_array().unwrap();
    assert_eq!(fixtures.len(), 3);

    for f in fixtures {
        let name = f["file"].as_str().unwrap();
        let path = dir.join(name);

        // Read-only, as the reminder helper opens it.
        let ro = Library::open(&path, Mode::ReadOnly).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(ro.schema_version().unwrap(), 9, "{name}");
        assert!(ro.integrity_check(false).unwrap().is_empty(), "{name} integrity");
        assert_eq!(ro.foreign_key_violations().unwrap(), 0, "{name} foreign keys");

        let ts_schema: Vec<(String, String, String)> = f["schema"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| (r[0].as_str().unwrap().into(), r[1].as_str().unwrap().into(), r[2].as_str().unwrap().into()))
            .collect();
        assert_eq!(ro.schema_dump().unwrap(), ts_schema, "{name}: schema as read by Rust");
        assert_eq!(rust_schema, ts_schema, "{name}: schema migrated by Rust vs TypeScript");

        for (table, n) in f["counts"].as_object().unwrap() {
            let got: i64 = ro.conn.query_row(&format!("SELECT count(*) FROM \"{table}\""), [], |r| r.get(0)).unwrap();
            assert_eq!(got, n.as_i64().unwrap(), "{name}: rows in {table}");
        }
        assert_eq!(mp_db::item_count(&ro).unwrap(), f["items"].as_i64().unwrap(), "{name}: items");
        drop(ro);

        // Read-write on a copy: the migrator accepts the TypeScript checksums, nothing pending.
        let copy = dir.join(format!("rw-{name}"));
        std::fs::copy(&path, &copy).unwrap();
        let mut rw = Library::open(&copy, Mode::ReadWrite).unwrap();
        let r = migrate(&mut rw, MigrateOptions::default()).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!((r.from, r.to, r.applied.len()), (9, 9, 0), "{name}");
        if name == "typical.sqlite" {
            // Full-text search works on data written by TypeScript.
            let hits: i64 = rw
                .conn
                .query_row("SELECT count(*) FROM items_fts WHERE items_fts MATCH 'Severance'", [], |r| r.get(0))
                .unwrap();
            assert!(hits > 0, "FTS5 finds TypeScript-written rows");
        }
        drop(rw);
        for suffix in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(dir.join(format!("rw-{name}{suffix}")));
        }
    }

    // A library created and migrated by Rust, for the TypeScript side of the check.
    let out = dir.join("rust-created.sqlite");
    for suffix in ["", "-wal", "-shm"] {
        let _ = std::fs::remove_file(dir.join(format!("rust-created.sqlite{suffix}")));
    }
    let mut lib = Library::open(&out, Mode::ReadWrite).unwrap();
    migrate(&mut lib, MigrateOptions { now: Some("2026-12-13T12:00:00.000Z".into()), ..Default::default() }).unwrap();
    lib.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)").unwrap();
    println!(
        "compat: {} TypeScript fixtures verified; wrote rust-created.sqlite (SQLite {})",
        fixtures.len(),
        lib.sqlite_version()
    );
}
