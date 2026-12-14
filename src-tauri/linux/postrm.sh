#!/bin/sh
# Maybe Pile (Tauri): refresh caches so the removed entry and icon disappear (best-effort).
if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications >/dev/null 2>&1 || true
fi
if hash gtk-update-icon-cache 2>/dev/null; then
    gtk-update-icon-cache -f -t /usr/share/icons/hicolor >/dev/null 2>&1 || true
fi
if hash xdg-desktop-menu 2>/dev/null; then
    xdg-desktop-menu forceupdate >/dev/null 2>&1 || true
fi
exit 0
