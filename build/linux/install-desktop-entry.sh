#!/bin/sh
# Maybe Pile — add (or remove) a per-user application-menu entry for the tar.gz build.
# No root needed; only touches files under ~/.local/share. See docs/linux-integration.md.
#
#   ./install-desktop-entry.sh            add / repair the menu entry and icons
#   ./install-desktop-entry.sh --remove   remove them again
set -eu

ID=maybe-pile
NAME="Maybe Pile"
SIZES="16 24 32 48 64 96 128 256 512"

HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
DATA=${XDG_DATA_HOME:-"$HOME/.local/share"}
APPS="$DATA/applications"
ICONS="$DATA/icons/hicolor"
ENTRY="$APPS/$ID.desktop"

refresh() {
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APPS" >/dev/null 2>&1 || true
  command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -t "$ICONS" >/dev/null 2>&1 || true
}

if [ "${1:-}" = "--remove" ]; then
  rm -f "$ENTRY"
  for s in $SIZES; do rm -f "$ICONS/${s}x${s}/apps/$ID.png"; done
  rm -f "$ICONS/scalable/apps/$ID.svg"
  refresh
  echo "Removed the $NAME menu entry."
  exit 0
fi

EXE="$HERE/$ID"
[ -x "$EXE" ] || { echo "Cannot find $EXE — run this script from the extracted Maybe Pile folder." >&2; exit 1; }

# Desktop Entry Exec quoting: wrap in double quotes and escape \ " ` $ (spec "Exec key"), and
# double any % so it is not read as a field code. Control characters are refused.
case "$EXE" in
  *"
"*) echo "The folder path contains a line break; move Maybe Pile to a simpler path." >&2; exit 1 ;;
esac
QUOTED=$(printf '%s' "$EXE" | sed -e 's/\\/\\\\\\\\/g' -e 's/"/\\\\"/g' -e 's/`/\\\\`/g' -e 's/\$/\\\\$/g' -e 's/%/%%/g')

mkdir -p "$APPS"
for s in $SIZES; do
  if [ -f "$HERE/icons/${s}x${s}.png" ]; then
    mkdir -p "$ICONS/${s}x${s}/apps"
    cp -f "$HERE/icons/${s}x${s}.png" "$ICONS/${s}x${s}/apps/$ID.png"
  fi
done
if [ -f "$HERE/icons/$ID.svg" ]; then
  mkdir -p "$ICONS/scalable/apps"
  cp -f "$HERE/icons/$ID.svg" "$ICONS/scalable/apps/$ID.svg"
fi

TMP="$ENTRY.tmp.$$"
cat > "$TMP" <<EOF
[Desktop Entry]
Type=Application
Name=$NAME
GenericName=Media backlog
Comment=Someday, maybe. Now organized.
Exec="$QUOTED" %U
Icon=$ID
Terminal=false
StartupNotify=true
StartupWMClass=$NAME
Categories=Utility;
Keywords=backlog;movies;tv;games;books;tracker;
MimeType=application/x-maybepile-backup;x-scheme-handler/maybepile;
X-MaybePile-Integration=tarball
EOF
mv -f "$TMP" "$ENTRY"
refresh
echo "Added $NAME to your application menu ($ENTRY)."
echo "If the icon does not show yet, log out and back in."
