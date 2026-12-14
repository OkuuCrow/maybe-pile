#!/bin/sh
# Maybe Pile (Tauri): make the launcher icon and menu entry appear right away
# (docs/linux-integration.md). Best-effort: a missing tool never fails the install.
if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications >/dev/null 2>&1 || true
fi
if hash update-mime-database 2>/dev/null; then
    update-mime-database /usr/share/mime >/dev/null 2>&1 || true
fi
if hash gtk-update-icon-cache 2>/dev/null; then
    gtk-update-icon-cache -f -t /usr/share/icons/hicolor >/dev/null 2>&1 || true
fi
if hash xdg-icon-resource 2>/dev/null; then
    xdg-icon-resource forceupdate --theme hicolor >/dev/null 2>&1 || true
fi
if hash xdg-desktop-menu 2>/dev/null; then
    xdg-desktop-menu forceupdate >/dev/null 2>&1 || true
fi
exit 0
