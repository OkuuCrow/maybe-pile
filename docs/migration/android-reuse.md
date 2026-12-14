# Reusing the Rust crates in the Android edition (Part 3, §10: groundwork only)

Nothing here changes the Android project or its prompt. This page records which Rust crates
could later be shared with the Android (Kotlin) edition through **UniFFI**, and how.

## Candidates

| Crate | Reusable on Android? | Why |
| --- | --- | --- |
| `mp-core` | **Yes**, the main candidate | No I/O, no Tauri, no desktop crates. Its dependencies are only `serde`, `serde_json`, `regex` and `unicode-normalization`, all of which build for `aarch64-linux-android`. Clocks and environment lookups are injected (`resolve_data_location` takes closures; time functions take milliseconds) |
| `mp-io` (not created yet) | Partly | The format parsers and writers (`.mpbackup` manifest, JSON/CSV export, theme/layout/view/template/keys files) are pure and shareable. The file-system and dialog parts are desktop-only and must stay out of the shared part |
| `mp-db` | Possibly, later | `rusqlite` with `bundled` builds for Android. However, the Android app has its own Room schema, so sharing the database layer means a schema decision first. Not recommended until the formats converge |
| `mp-notify` | No | Android uses WorkManager and its own notification channels. Only the claim idea carries over |
| `mp-helper`, `mp-app` (src-tauri) | No | Desktop processes |
| `mp-providers` (not created yet) | Possibly | `reqwest` + rustls builds for Android, but provider keys and rate limits are per platform. Decide when it exists |

## Keeping `mp-core` Android-ready

- No `std::fs`, `std::process`, `std::env` or thread spawning inside `mp-core`. Callers inject
  these. Today this holds by review; a CI step `cargo build -p mp-core --target
  aarch64-linux-android` would enforce it (next step).
- Public functions take and return plain data: strings, numbers, `Vec`, and structs with
  `serde`. UniFFI can wrap those with a thin `mp-core-ffi` crate (`#[uniffi::export]`) without
  touching `mp-core` itself.
- Errors are `UserSafeError { code, message, recovery }`, which maps to a Kotlin sealed class.

## Shared golden vectors

`tests/golden/*.json` (aspects, gaps, resume point, shortcuts, tags) are the contract between
implementations:
- TypeScript reads them in `tests/unit`;
- Rust reads them **unchanged** in `crates/mp-core/tests/golden.rs`;
- Kotlin would read the same files in its unit tests.

Once Android calls `mp-core` through UniFFI, its own copies of these rules can be deleted, and
the vectors keep TypeScript, Rust and any remaining Kotlin code in step. If a vector and an
implementation disagree, the implementation is wrong unless a bug in the vector is proven and
written down.

## Not done here

- No UniFFI crate.
- No Android build.
- No change to the Android app.
