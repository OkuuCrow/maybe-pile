#!/usr/bin/env bash
# Runs cargo inside the mp-rust Linux image (Windows App Control on the dev machine blocks
# freshly built unsigned binaries, so cargo tests run here). Usage: scripts/cargo-docker.sh test --workspace
# or, for any other command in the same image: scripts/cargo-docker.sh --sh "node scripts/rust-licenses.mjs"
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd -W 2>/dev/null || pwd)"
MSYS_NO_PATHCONV=1 docker run --rm \
  -v "$ROOT:/src" -v mp-cargo-registry:/opt/cargo/registry -v mp-cargo-target:/tmp/target \
  -e CARGO_TARGET_DIR=/tmp/target -e MP_DIFF_CORPUS="${MP_DIFF_CORPUS:-}" -w /src mp-rust:latest \
  bash -lc "$(if [ "${1:-}" = "--sh" ]; then shift; echo "$*"; else echo "cargo $*"; fi)"
