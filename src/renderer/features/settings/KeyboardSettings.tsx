/**
 * Settings → Keyboard (2.4 §8, Full mode). Every remappable command is listed with its
 * current keys. "Change" records the next key press (Esc cancels, Backspace removes the
 * binding); conflicts offer Replace / Swap / Cancel; reserved keys are refused with the
 * reason. Profiles: Default and Fewer shortcuts. Single-key shortcuts can be turned off
 * (WCAG 2.1.4). Profiles export to and import from a .mpkeys.json file (previewed first).
 */
import { useEffect, useMemo, useState } from 'react';
import {
  COMMANDS,
  SCOPES,
  SCOPE_LABELS,
  applyBinding,
  checkBinding,
  chordFromEvent,
  displayBinding,
  formatChord,
  resetCommand,
  resolveBindings,
  type Conflict,
  type ShortcutSettings,
} from '../../../domain/shortcuts';
import { call, errorOf, getApi } from '../../app/api';
import { useApp } from '../../app/context';
import { IS_MAC } from '../../app/keymap';
import { useToast } from '../../app/toast';
import { ConfirmDialog, Dialog } from '../../components/Dialog';
import { Loading, Notice } from '../../components/Bits';
import { Checkbox, SelectField, TextField } from '../../components/Fields';

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'OS']);

export function KeyboardSettings() {
  const app = useApp();
  const toast = useToast();
  const s = app.settings?.shortcuts;
  const [filter, setFilter] = useState('');
  const [recording, setRecording] = useState<{ id: string; index: number | null } | null>(null);
  const [pending, setPending] = useState<{
    id: string;
    index: number | null;
    binding: string;
    conflicts: Conflict[];
  } | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [preview, setPreview] = useState<{ settings: ShortcutSettings; warnings: string[] } | null>(null);
  const bindings = useMemo(
    () => (s ? resolveBindings({ ...s, singleKeys: true }) : new Map<string, string[]>()),
    [s],
  );

  const save = async (next: ShortcutSettings, message: string) => {
    try {
      await app.updateSettings({ shortcuts: next });
      toast.show({ kind: 'info', message }, 2500);
    } catch (e) {
      toast.error(errorOf(e));
    }
  };

  // Recording: the next non-modifier key press becomes the binding.
  useEffect(() => {
    if (!recording || !s) return;
    const onKey = (e: KeyboardEvent) => {
      if (MODIFIER_KEYS.has(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
      if (plain && e.key === 'Escape') {
        setRecording(null);
        return;
      }
      if (plain && (e.key === 'Backspace' || e.key === 'Delete')) {
        const mine = [...(bindings.get(recording.id) ?? [])];
        if (recording.index !== null) mine.splice(recording.index, 1);
        setRecording(null);
        void save({ ...s, overrides: { ...s.overrides, [recording.id]: mine } }, 'Shortcut removed.');
        return;
      }
      const chord = chordFromEvent(e, IS_MAC);
      if (!chord) return;
      const check = checkBinding(bindings, recording.id, formatChord(chord));
      setRecording(null);
      if (!check.ok) {
        setRefusal(check.message);
        return;
      }
      setRefusal(null);
      if (check.conflicts.length > 0)
        setPending({ ...recording, binding: check.binding, conflicts: check.conflicts });
      else
        void save(
          applyBinding(s, recording.id, check.binding, 'add', recording.index),
          `Shortcut set to ${displayBinding(check.binding, IS_MAC)}.`,
        );
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording, s, bindings]);

  if (!s) return <Loading />;

  const f = filter.trim().toLowerCase();
  const matches = (id: string, label: string) =>
    !f ||
    label.toLowerCase().includes(f) ||
    (bindings.get(id) ?? []).some((b) => displayBinding(b, IS_MAC).toLowerCase().includes(f));

  const importFile = async () => {
    try {
      const r = await call(getApi().shortcuts.importFile());
      if (r) setPreview(r);
    } catch (e) {
      toast.error(errorOf(e));
    }
  };
  const exportFile = async () => {
    try {
      const r = await call(getApi().shortcuts.exportFile());
      if (r) toast.success(`Saved “${r.fileLabel}”.`);
    } catch (e) {
      toast.error(errorOf(e));
    }
  };
  const qc = app.settings?.quickCapture;

  return (
    <div className="keyboard-settings">
      <p>
        Every shortcut also has a button or menu item; shortcuts only make it faster. Press <kbd>?</kbd>{' '}
        anywhere to see the current list.
      </p>
      <div className="row wrap">
        <SelectField
          label="Profile"
          value={s.profile}
          options={[
            { value: 'default', label: 'Default' },
            { value: 'fewer', label: 'Fewer shortcuts (only Ctrl/⌘ combinations)' },
          ]}
          onChange={(v) => void save({ ...s, profile: v }, 'Profile changed.')}
        />
      </div>
      <Checkbox
        label="Allow single-key shortcuts (like N or /)"
        hint="Single keys never fire while you are typing in a text field. Turn this off if you use speech input or press keys by accident."
        checked={s.singleKeys}
        onChange={(v) =>
          void save({ ...s, singleKeys: v }, v ? 'Single-key shortcuts on.' : 'Single-key shortcuts off.')
        }
      />
      <div className="row wrap">
        <button type="button" className="button" onClick={() => void exportFile()}>
          Export shortcuts…
        </button>
        <button type="button" className="button" onClick={() => void importFile()}>
          Import shortcuts…
        </button>
        <button
          type="button"
          className="button"
          onClick={() => setConfirmReset(true)}
          disabled={Object.keys(s.overrides).length === 0}
        >
          Reset all to profile
        </button>
      </div>

      <TextField label="Find a command or key" value={filter} onChange={setFilter} />
      <div role="status" className="visually-hidden">
        {recording ? 'Press the new key combination. Escape cancels; Backspace removes the shortcut.' : ''}
      </div>
      {refusal && <Notice kind="warning">{refusal}</Notice>}

      {SCOPES.map((scope) => {
        const cmds = COMMANDS.filter((c) => c.scope === scope && matches(c.id, c.label));
        if (cmds.length === 0) return null;
        return (
          <section key={scope} aria-labelledby={`kb-${scope}`}>
            <h3 id={`kb-${scope}`}>{SCOPE_LABELS[scope]}</h3>
            <table className="table keys-table">
              <thead>
                <tr>
                  <th scope="col">Command</th>
                  <th scope="col">Keys</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {cmds.map((c) => {
                  const b = bindings.get(c.id) ?? [];
                  const changed = Object.hasOwn(s.overrides, c.id);
                  const rec = recording?.id === c.id;
                  return (
                    <tr key={c.id}>
                      <th scope="row">
                        {c.label}
                        <div className="field-hint">Also: {c.uiEquivalent}</div>
                      </th>
                      <td>
                        {b.length === 0 ? (
                          <span className="muted">None</span>
                        ) : (
                          b.map((x, i) => (
                            <span key={x} className="key-binding">
                              <kbd>{displayBinding(x, IS_MAC)}</kbd>
                              {!s.singleKeys && !c.fixed && !x.includes('+') && !x.includes(' ') && (
                                <span className="muted"> (off)</span>
                              )}
                              {!c.fixed && (
                                <button
                                  type="button"
                                  className="button button-small"
                                  aria-label={`Change ${displayBinding(x, IS_MAC)} for ${c.label}`}
                                  onClick={() => setRecording({ id: c.id, index: i })}
                                >
                                  Change
                                </button>
                              )}
                            </span>
                          ))
                        )}
                        {rec && (
                          <span className="recording" aria-hidden="true">
                            {' '}
                            Press keys… (Esc cancels)
                          </span>
                        )}
                      </td>
                      <td>
                        {c.fixed ? (
                          <span className="muted">Fixed</span>
                        ) : (
                          <span className="row wrap">
                            {b.length < 4 && (
                              <button
                                type="button"
                                className="button button-small"
                                aria-label={`Add a shortcut for ${c.label}`}
                                onClick={() => setRecording({ id: c.id, index: null })}
                              >
                                Add
                              </button>
                            )}
                            {changed && (
                              <button
                                type="button"
                                className="button button-small"
                                aria-label={`Reset ${c.label} to the profile`}
                                onClick={() => void save(resetCommand(s, c.id), 'Shortcut reset.')}
                              >
                                Reset
                              </button>
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}

      <section aria-labelledby="kb-global">
        <h3 id="kb-global">Global shortcut</h3>
        <p>
          Quick Capture (works when the app is in the background):{' '}
          {qc?.globalShortcut ? <kbd>{qc.accelerator}</kbd> : <span className="muted">off</span>}. Change it
          in <a href="#/settings/features">Settings → Features</a>.
        </p>
      </section>

      {pending && (
        <Dialog
          title="Shortcut already in use"
          size="small"
          role="alertdialog"
          onClose={() => setPending(null)}
          footer={
            <>
              <button type="button" className="button" onClick={() => setPending(null)}>
                Cancel
              </button>
              {pending.index !== null && (
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    const p = pending;
                    setPending(null);
                    void save(applyBinding(s, p.id, p.binding, 'swap', p.index), 'Shortcuts swapped.');
                  }}
                >
                  Swap
                </button>
              )}
              <button
                type="button"
                className="button button-primary"
                onClick={() => {
                  const p = pending;
                  setPending(null);
                  void save(applyBinding(s, p.id, p.binding, 'replace', p.index), 'Shortcut reassigned.');
                }}
              >
                Replace
              </button>
            </>
          }
        >
          <p>
            <kbd>{displayBinding(pending.binding, IS_MAC)}</kbd> is used by{' '}
            {pending.conflicts.map((c) => `“${c.label}”`).join(', ')}. Replace removes it there
            {pending.index !== null ? '; Swap gives that command your old key' : ''}.
          </p>
        </Dialog>
      )}
      {confirmReset && (
        <ConfirmDialog
          title="Reset all shortcuts?"
          message="Every changed shortcut goes back to the current profile."
          confirmLabel="Reset all"
          onCancel={() => setConfirmReset(false)}
          onConfirm={() => {
            setConfirmReset(false);
            void save({ ...s, overrides: {} }, 'All shortcuts reset.');
          }}
        />
      )}
      {preview && (
        <Dialog
          title="Import shortcuts"
          onClose={() => setPreview(null)}
          footer={
            <>
              <button type="button" className="button" onClick={() => setPreview(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={() => {
                  const p = preview;
                  setPreview(null);
                  void save(p.settings, 'Shortcuts imported.');
                }}
              >
                Use these shortcuts
              </button>
            </>
          }
        >
          <p>
            Profile: {preview.settings.profile === 'fewer' ? 'Fewer shortcuts' : 'Default'}. Single-key
            shortcuts: {preview.settings.singleKeys ? 'on' : 'off'}. Changed commands:{' '}
            {Object.keys(preview.settings.overrides).length}.
          </p>
          {Object.keys(preview.settings.overrides).length > 0 && (
            <ul className="plain-list">
              {Object.entries(preview.settings.overrides).map(([id, keys]) => (
                <li key={id}>
                  {COMMANDS.find((c) => c.id === id)?.label ?? id}:{' '}
                  {keys.length === 0 ? 'none' : keys.map((k) => displayBinding(k, IS_MAC)).join(', ')}
                </li>
              ))}
            </ul>
          )}
          {preview.warnings.length > 0 && (
            <Notice kind="warning">
              <ul className="plain-list">
                {preview.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Notice>
          )}
        </Dialog>
      )}
    </div>
  );
}
