/**
 * The `?` overlay. Lists every command from the shared registry with the user's CURRENT
 * bindings (2.4 §8), grouped by scope, plus each command's visible UI equivalent, so no
 * action is keyboard-only. Keys that belong to one screen only (import review) follow.
 */
import { COMMANDS, SCOPES, SCOPE_LABELS, displayBinding } from '../../domain/shortcuts';
import { Dialog } from '../components/Dialog';
import { useApp } from './context';
import { IS_MAC, useBindings } from './keymap';

const SCREEN_KEYS: { keys: string; description: string }[] = [
  {
    keys: 'Space / Shift+↑↓ / Ctrl/⌘+A',
    description: 'Import review list: select, extend, select all shown',
  },
  { keys: 'I / O', description: 'Import review list: ignore / open on Steam (focused game)' },
  { keys: '← / → / Enter / Esc', description: 'Quick look: previous / next / open / close' },
  {
    keys: 'J / K / W / S / D',
    description: 'Review gaps: next / previous item, mark watched, mark skipped, dismiss',
  },
];

export function ShortcutsOverlay({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const bindings = useBindings();
  const singleOff = app.settings?.shortcuts.singleKeys === false;
  const qc = app.settings?.quickCapture;
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose} size="large">
      <p className="muted">
        These are your current shortcuts.{' '}
        {app.level === 'full' && <a href="#/settings/keyboard">Change them in Settings → Keyboard</a>}
        {singleOff && ' Single-key shortcuts are turned off.'}
      </p>
      {SCOPES.map((scope) => {
        const cmds = COMMANDS.filter((c) => c.scope === scope);
        if (cmds.length === 0) return null;
        return (
          <table className="table shortcuts-table" key={scope}>
            <caption>{SCOPE_LABELS[scope]}</caption>
            <thead>
              <tr>
                <th scope="col">Action</th>
                <th scope="col">Shortcut</th>
                <th scope="col">Without the keyboard</th>
              </tr>
            </thead>
            <tbody>
              {cmds.map((c) => {
                const b = bindings.get(c.id) ?? [];
                return (
                  <tr key={c.id}>
                    <td>{c.label}</td>
                    <td>
                      {b.length === 0 ? (
                        <span className="muted">None</span>
                      ) : (
                        b.map((x, i) => (
                          <span key={x}>
                            {i > 0 && <span className="muted"> or </span>}
                            <kbd>{displayBinding(x, IS_MAC)}</kbd>
                          </span>
                        ))
                      )}
                    </td>
                    <td className="muted">{c.uiEquivalent}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        );
      })}
      <table className="table shortcuts-table">
        <caption>On specific screens</caption>
        <thead>
          <tr>
            <th scope="col">Action</th>
            <th scope="col">Shortcut</th>
          </tr>
        </thead>
        <tbody>
          {SCREEN_KEYS.map((s) => (
            <tr key={s.description}>
              <td>{s.description}</td>
              <td>
                <kbd>{s.keys}</kbd>
              </td>
            </tr>
          ))}
          <tr>
            <td>Quick Capture from anywhere on your computer (global shortcut)</td>
            <td>
              {qc?.globalShortcut ? <kbd>{qc.accelerator}</kbd> : <span className="muted">Off</span>}{' '}
              <a href="#/settings/interface">(set in Settings → Interface)</a>
            </td>
          </tr>
        </tbody>
      </table>
      <p className="muted">Single-key shortcuts are ignored while you are typing in a text field.</p>
    </Dialog>
  );
}
