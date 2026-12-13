# Custom keyboard shortcuts (2.4, Full mode)

**Settings → Keyboard** lists every command from the command registry (`src/domain/shortcuts.ts`),
grouped by scope: *Everywhere*, *Library list*, *Item details*, *Dialogs*. Each row shows the current
keys and where the same action is in the interface (every shortcut has a visible equivalent).

- **Change / Add:** the button waits for the next key combination. **Esc** cancels, **Backspace**
  removes that shortcut. A combination already used in an overlapping scope opens *Shortcut already in
  use* with **Replace**, **Swap** (when changing an existing key) or **Cancel**.
- **Refused keys:** text editing and system keys (Ctrl/⌘+C/V/X/A/Z/Y, Ctrl+Shift+Z, Ctrl/⌘+Q/W/H/M,
  Alt+F4, zoom keys, F11, Tab, Esc, Enter, Space) with the reason shown. Number keys 0–5 stay reserved
  for rating in the library.
- **Reset** per command, **Reset all to profile**. Profiles: **Default** and **Fewer shortcuts** (only
  Ctrl/⌘ combinations).
- **Allow single-key shortcuts** (WCAG 2.1.4): single keys never fire while typing in a field. Turn
  this off to disable them entirely; modifier shortcuts keep working.
- **Two-step shortcuts** such as `G` then `D` wait up to 1.2 seconds for the second key.
- **Platforms:** `Mod` is Ctrl on Windows/Linux and ⌘ on macOS. Matching uses the produced Latin
  letter when there is one and the physical key otherwise, so AZERTY, QWERTZ and Cyrillic layouts
  work (fixtures in `tests/golden/shortcuts.json`).
- **Menus:** the application menu's accelerators follow your bindings.
- **Export / Import** a profile as `.mpkeys.json` (`{"format":"maybepile-keys","version":1,...}`).
  Imports are capped at 64 KB, parsed strictly (never evaluated), and only known command ids and
  valid key syntax are kept. Unknown commands, reserved keys and clashes are dropped with a warning.
  You see a preview and choose **Use these shortcuts**.
- **Quick Capture's global shortcut** keeps its own opt-in setting (Settings → Features) and is shown
  here read-only.
- The **?** overlay always shows your current keys.

Stored in settings (`shortcuts`), included in JSON exports (only if not already set on the target)
and in full backups.
