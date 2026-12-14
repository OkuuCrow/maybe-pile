//! Maybe Pile core logic: pure, deterministic, no I/O and no Tauri, so it can be shared with
//! the reminder helper and, later, the Android edition (UniFFI).
//!
//! Every module is a port of a TypeScript module in `src/domain/`. The shared golden vectors in
//! `tests/golden/` are consumed unchanged (`tests/golden.rs`), and the differential test
//! (`tests/differential.rs`, `npm run test:differential`) compares both implementations on a
//! generated corpus.
#![forbid(unsafe_code)]

pub mod aspects;
pub mod error;
pub mod gaps;
pub mod js;
pub mod paths;
pub mod resume_point;
pub mod shortcuts;
pub mod tags;
pub mod time;
