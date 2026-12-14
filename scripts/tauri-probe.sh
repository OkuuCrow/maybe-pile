#!/usr/bin/env bash
# Webview compatibility probe on Linux/WebKitGTK (docs/migration/webview-compat.md).
# Runs on Linux with WebKitGTK 4.1, Xvfb and dbus (the mp-rust image, or CI). Needs a frontend
# built with
#   MP_COMPAT=1 npm run build:renderer   (adds compat.html; never shipped)
# It builds the shell with that frontend embedded, starts it under Xvfb with a throwaway data
# folder, waits for the probe's report and copies it to target/compat/webview-linux.json.
# A probe that stalls leaves its last stage in target/compat/webview-linux.partial.json.
set -euo pipefail
cd "$(dirname "$0")/.."
TARGET_DIR="${CARGO_TARGET_DIR:-target}"
test -f dist/renderer/compat.html || { echo "dist/renderer/compat.html missing: build with MP_COMPAT=1" >&2; exit 2; }
cargo build -p mp-app --features custom-protocol
DATA="$(mktemp -d)"
mkdir -p "$DATA/artwork" target/compat
cp build/icon.png "$DATA/artwork/compat123.png"
OUT="$DATA/report.json"
export MAYBEPILE_USER_DATA="$DATA" MP_COMPAT_OUT="$OUT" MP_COMPAT_EXIT=1
# Test environment only: containers have no user namespaces for WebKit's bubblewrap sandbox,
# and no GPU. Release builds never set these.
export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1 WEBKIT_DISABLE_COMPOSITING_MODE=1 LIBGL_ALWAYS_SOFTWARE=1
SECONDS=0
timeout 120 dbus-run-session -- xvfb-run -a -s "-screen 0 1280x900x24" "$TARGET_DIR/debug/maybe-pile" \
  || echo "shell exit $? after ${SECONDS}s" >&2
cp "$OUT" target/compat/webview-linux.partial.json 2>/dev/null || true
test -s "$OUT" || { echo "no report written" >&2; exit 1; }
cp "$OUT" target/compat/webview-linux.json
cat target/compat/webview-linux.json
