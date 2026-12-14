#!/usr/bin/env bash
# Electron vs Tauri measurements on Linux (docs/migration/tauri-decisions.md, "Measurements").
# Runs INSIDE the mp-rust image as the unprivileged `node` user, on one Xvfb display, with a
# fresh data folder per launch. Inputs (built beforehand, see docs/building.md):
#   target/shells/tauri-release        release shell, bundled frontend (no probe page)
#   target/shells/tauri-probe          release shell, frontend built with MP_COMPAT=1
#   target/electron-linux/linux-unpacked.tgz   electron-builder linux-unpacked of the same version
# Output: target/measure/*.json. Idle memory is PSS (shared pages split fairly between
# processes) summed over the whole process tree after IDLE seconds; RSS is listed as well.
set -euo pipefail
IDLE="${IDLE:-60}"
ROOT=/src
OUT="$ROOT/target/measure"
mkdir -p "$OUT"
W="$(mktemp -d)"
tar -xzf "$ROOT/target/electron-linux/linux-unpacked.tgz" -C "$W"
ELECTRON="$W/linux-unpacked/maybe-pile"
cp "$ROOT/target/shells/tauri-release" "$ROOT/target/shells/tauri-probe" "$W/" && chmod +x "$W/tauri-release" "$W/tauri-probe"

Xvfb :99 -screen 0 1280x900x24 >/dev/null 2>&1 &
XVFB=$!
trap 'kill $XVFB 2>/dev/null || true' EXIT
export DISPLAY=:99
export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1 WEBKIT_DISABLE_COMPOSITING_MODE=1 LIBGL_ALWAYS_SOFTWARE=1
sleep 1

tree_pids() {
  local all="$1" frontier="$1" next
  while [ -n "$frontier" ]; do
    next=""
    for p in $frontier; do next="$next $(pgrep -P "$p" | tr '\n' ' ')"; done
    next="$(echo $next)"
    all="$all $next"
    frontier="$next"
  done
  echo $all
}

measure_idle() { # name, command...
  local name="$1"; shift
  local data; data="$(mktemp -d)"
  MAYBEPILE_USER_DATA="$data" "$@" >/dev/null 2>&1 &
  local pid=$!
  sleep "$IDLE"
  local pss=0 rss=0 n=0
  for p in $(tree_pids "$pid"); do
    [ -r "/proc/$p/smaps_rollup" ] || continue
    pss=$((pss + $(awk '/^Pss:/{print $2}' "/proc/$p/smaps_rollup")))
    rss=$((rss + $(awk '/^Rss:/{print $2}' "/proc/$p/smaps_rollup")))
    n=$((n + 1))
  done
  kill "$pid" 2>/dev/null || true
  sleep 2
  pkill -P "$pid" 2>/dev/null || true
  printf '{"shell":"%s","idleSeconds":%s,"processes":%s,"pssMiB":%s,"rssMiB":%s}\n' \
    "$name" "$IDLE" "$n" "$(awk "BEGIN{printf \"%.1f\", $pss/1024}")" "$(awk "BEGIN{printf \"%.1f\", $rss/1024}")" \
    | tee "$OUT/idle-$name.json"
}

measure_idle electron "$ELECTRON" --no-sandbox
measure_idle tauri "$W/tauri-release"

# Startup finish line for both: the app frame's main navigation (see compat.ts SHELL_READY).
# Tauri: process start → nav rendered (reported from inside the page), 3 runs.
: > "$OUT/startup-tauri.jsonl"
for i in 1 2 3; do
  data="$(mktemp -d)"
  MAYBEPILE_USER_DATA="$data" MP_COMPAT_OUT="$data/r.json" MP_COMPAT_EXIT=1 MP_COMPAT_MODE=startup \
    timeout 60 "$W/tauri-probe" >/dev/null 2>&1 || true
  node -e 'const r=require(process.argv[1]);console.log(JSON.stringify({toShellReadyMs:r.shell.msSinceProcessStart,fcpMs:r.metrics.fcpMs,ready:r.results["startup.shell-ready"].ok}))' "$data/r.json" \
    | tee -a "$OUT/startup-tauri.jsonl"
done

# Electron startup: the same Playwright spec as Part 2, against the packaged build.
if [ -d /tmp/w/node_modules/@playwright/test ]; then
  (cd /tmp/w && MP_ELECTRON_EXE="$ELECTRON" MP_STARTUP_SELECTOR='nav[aria-label="Main"]' MP_VISUAL_OUT="$OUT" MP_STARTUP_LABEL=electron-packaged \
    npx playwright test tests/e2e/startup.spec.ts --reporter=line) || true
fi
