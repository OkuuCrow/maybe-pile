/**
 * 2.3 Settings sections: Polish Pack options (§3), the editable drop-reason list,
 * Markdown export (Settings → Data) and Linux "Add to application menu" (Settings → About).
 */
import { useEffect, useId, useState } from 'react';
import { MEDIA_TYPES, type MediaType } from '../../../shared/enums';
import type { PolishSettings } from '../../../shared/schemas';
import type {
  DropReasonView,
  IntegrationStatusView,
  MdPreviewView,
  PlannedFileView,
} from '../../../shared/ipc-contract-23';
import { call, errorOf, getApi } from '../../app/api';
import { useApp } from '../../app/context';
import { fmtBytes, typeLabelPlural } from '../../app/strings';
import { useToast } from '../../app/toast';
import { ConfirmDialog } from '../../components/Dialog';
import { Toggle } from '../notifications/shared';
import { clearRecent } from './recent';

/* ------------------------------------------------------------------ options */

export function PolishSettingsSection() {
  const app = useApp();
  const toast = useToast();
  const gid = useId();
  const s = app.settings;
  if (!s) return null;
  const p = s.polish;
  const set = (patch: Partial<PolishSettings>) =>
    void app.updateSettings({ polish: { ...p, ...patch } }).catch((e: unknown) => toast.error(errorOf(e)));
  const full = app.level === 'full';
  return (
    <section className="subsection" aria-labelledby={`${gid}-h`}>
      <h3 id={`${gid}-h`}>Small helpers</h3>
      <Toggle
        label="Rate with number keys (1–5 stars, Shift for half stars, 0 clears)"
        checked={p.numberKeyRating}
        onChange={(v) => set({ numberKeyRating: v })}
      />
      <Toggle
        label="Remember recent searches (this computer only)"
        checked={p.recentSearches}
        onChange={(v) => set({ recentSearches: v })}
      />
      <button
        type="button"
        className="button button-small"
        onClick={() => {
          clearRecent();
          toast.success('Recent searches cleared.');
        }}
      >
        Clear recent searches
      </button>
      {full && (
        <>
          <Toggle
            label="Show “On this day” on Home"
            checked={p.onThisDay}
            onChange={(v) => set({ onThisDay: v })}
          />
          <Toggle
            label="Ask for a reason when something is dropped (always skippable)"
            checked={p.dropReasonPrompt}
            onChange={(v) => set({ dropReasonPrompt: v })}
          />
          <div className="field field-inline">
            <label htmlFor={`${gid}-win`}>Finish-by estimate uses the last</label>
            <select
              id={`${gid}-win`}
              className="input input-inline"
              value={p.finishByWindowDays}
              onChange={(e) => set({ finishByWindowDays: Number(e.target.value) })}
            >
              {[14, 30, 60, 90].map((d) => (
                <option key={d} value={d}>
                  {d} days
                </option>
              ))}
            </select>
          </div>
          <fieldset className="check-group">
            <legend>In-progress soft limits (a reminder, never a block)</legend>
            <div className="row wrap">
              {MEDIA_TYPES.map((t) => (
                <div key={t} className="field field-inline">
                  <label htmlFor={`${gid}-lim-${t}`}>{typeLabelPlural(t)}</label>
                  <select
                    id={`${gid}-lim-${t}`}
                    className="input input-inline"
                    value={p.inProgressLimits[t] ?? ''}
                    onChange={(e) =>
                      set({
                        inProgressLimits: {
                          ...p.inProgressLimits,
                          [t]: e.target.value ? Number(e.target.value) : null,
                        } as Record<MediaType, number | null>,
                      })
                    }
                  >
                    <option value="">No limit</option>
                    {[1, 2, 3, 4, 5, 6, 8, 10, 15, 20].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </fieldset>
          <DropReasonsEditor />
        </>
      )}
      <p>
        <a href="#/whats-new">What’s new in this version</a> ·{' '}
        <label className="check-inline">
          <input
            type="checkbox"
            checked={!p.whatsNew.dontShow}
            onChange={(e) => set({ whatsNew: { ...p.whatsNew, dontShow: !e.target.checked } })}
          />{' '}
          Show “What’s new” after updates
        </label>
      </p>
    </section>
  );
}

/** Rename / add / archive. Archiving keeps the reason on items that already use it. */
function DropReasonsEditor() {
  const toast = useToast();
  const gid = useId();
  const [list, setList] = useState<DropReasonView[] | null>(null);
  const [newLabel, setNewLabel] = useState('');
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    void call(getApi().drops.reasons({ includeArchived: true }))
      .then(setList)
      .catch(() => setList([]));
  }, []);
  const run = async (fn: () => Promise<DropReasonView[]>) => {
    try {
      await fn();
      setList(await call(getApi().drops.reasons({ includeArchived: true })));
    } catch (e) {
      toast.error(errorOf(e));
    }
  };
  return (
    <fieldset className="check-group drop-reasons-editor">
      <legend>Drop reasons</legend>
      <ul className="plain-list">
        {(list ?? []).map((r) => (
          <li key={r.id} className="row wrap">
            <label htmlFor={`${gid}-${r.id}`} className="visually-hidden">
              Reason name
            </label>
            <input
              id={`${gid}-${r.id}`}
              className="input input-inline"
              maxLength={40}
              value={names[r.id] ?? r.label}
              disabled={r.archived}
              onChange={(e) => setNames((n) => ({ ...n, [r.id]: e.target.value }))}
            />
            {!r.archived && (names[r.id] ?? r.label) !== r.label && (
              <button
                type="button"
                className="button button-small"
                onClick={() =>
                  void run(() => call(getApi().drops.saveReason({ id: r.id, label: names[r.id] ?? r.label })))
                }
              >
                Rename
              </button>
            )}
            <span className="muted">
              {r.count} item{r.count === 1 ? '' : 's'}
              {r.archived ? ' · archived' : ''}
            </span>
            <button
              type="button"
              className="button button-small"
              onClick={() =>
                void run(() => call(getApi().drops.archiveReason({ id: r.id, archived: !r.archived })))
              }
            >
              {r.archived ? 'Restore' : 'Remove from list'}
            </button>
          </li>
        ))}
      </ul>
      <div className="row">
        <label htmlFor={`${gid}-new`}>New reason</label>
        <input
          id={`${gid}-new`}
          className="input input-inline"
          maxLength={40}
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
        />
        <button
          type="button"
          className="button button-small"
          disabled={!newLabel.trim()}
          onClick={() =>
            void run(() => call(getApi().drops.saveReason({ id: null, label: newLabel }))).then(() =>
              setNewLabel(''),
            )
          }
        >
          Add
        </button>
      </div>
      <p className="field-hint">
        Removing a reason from the list never removes it from items that already use it.
      </p>
    </fieldset>
  );
}

/* ------------------------------------------------------------------ §3.10 Markdown export */

export function MarkdownExportSection() {
  const app = useApp();
  const toast = useToast();
  const gid = useId();
  const [folder, setFolder] = useState<{ token: string; label: string } | null>(null);
  const [opts, setOpts] = useState({
    layout: 'per-item' as 'per-item' | 'combined',
    includeNotes: true,
    includeJournal: false,
    includeHighlights: false,
    includeSpoilers: false,
    includePrivate: false,
    copyArtwork: false,
  });
  const [preview, setPreview] = useState<MdPreviewView | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  if (app.level !== 'full') return null;
  const input = folder ? { token: folder.token, ids: null, ...opts } : null;
  const doPreview = async () => {
    if (!input) return;
    setBusy(true);
    try {
      setPreview(await call(getApi().mdExport.preview(input)));
    } catch (e) {
      toast.error(errorOf(e));
    } finally {
      setBusy(false);
    }
  };
  const write = async () => {
    if (!input) return;
    setBusy(true);
    try {
      const r = await call(getApi().mdExport.write(input));
      toast.success(
        `Exported ${r.written} file(s)${r.covers ? ` and ${r.covers} cover(s)` : ''}.${r.skipped.length ? ` ${r.skipped.length} existing file(s) were left untouched.` : ''}`,
      );
      setPreview(null);
    } catch (e) {
      toast.error(errorOf(e));
    } finally {
      setBusy(false);
    }
  };
  const opt = (k: keyof typeof opts, label: string, hint?: string) => (
    <Toggle
      label={label}
      {...(hint ? { hint } : {})}
      checked={opts[k] as boolean}
      onChange={(v) => (setOpts((o) => ({ ...o, [k]: v })), setPreview(null))}
    />
  );
  return (
    <section className="card" aria-labelledby={`${gid}-h`}>
      <h3 id={`${gid}-h`}>Export to Markdown</h3>
      <p className="muted">
        Markdown files with YAML front matter (for notes apps). Export only — JSON export and full backups are
        the formats that restore.
      </p>
      <fieldset className="segmented">
        <legend>Files</legend>
        <label className="radio-pill">
          <input
            type="radio"
            name={`${gid}-layout`}
            checked={opts.layout === 'per-item'}
            onChange={() => (setOpts((o) => ({ ...o, layout: 'per-item' })), setPreview(null))}
          />{' '}
          One file per item, a folder per type
        </label>
        <label className="radio-pill">
          <input
            type="radio"
            name={`${gid}-layout`}
            checked={opts.layout === 'combined'}
            onChange={() => (setOpts((o) => ({ ...o, layout: 'combined' })), setPreview(null))}
          />{' '}
          One combined file
        </label>
      </fieldset>
      {opt('includeNotes', 'Include notes')}
      {opt('includeJournal', 'Include journal entries')}
      {app.level === 'full' && opt('includeHighlights', 'Include highlights')}
      {opt('includeSpoilers', 'Include text marked as a spoiler')}
      {opt('includePrivate', 'Include private details (loans, prices paid, who recommended it)')}
      {opt('copyArtwork', 'Copy covers you chose yourself', 'Downloaded provider artwork is never copied.')}
      <div className="button-row">
        <button
          type="button"
          className="button"
          onClick={() =>
            void call(getApi().mdExport.chooseFolder())
              .then((f) => (setFolder(f), setPreview(null)))
              .catch((e: unknown) => toast.error(errorOf(e)))
          }
        >
          {folder ? `Folder: ${folder.label} — change…` : 'Choose folder…'}
        </button>
        <button type="button" className="button" disabled={!folder || busy} onClick={() => void doPreview()}>
          Preview
        </button>
        <button
          type="button"
          className="button button-primary"
          disabled={!preview || busy}
          onClick={() => setConfirm(true)}
        >
          Export
        </button>
      </div>
      {preview && (
        <div aria-live="polite">
          <p>
            {preview.files} file(s), {fmtBytes(preview.bytes)}.{' '}
            {preview.conflicts.length === 0
              ? 'No name conflicts.'
              : `${preview.conflicts.length} name(s) already exist in that folder; nothing is overwritten — new files get a number:`}
          </p>
          {preview.conflicts.length > 0 && (
            <ul className="plain-list small">
              {preview.conflicts.slice(0, 20).map((c) => (
                <li key={c.savedAs}>
                  {c.wanted} → <strong>{c.savedAs}</strong>
                </li>
              ))}
            </ul>
          )}
          {preview.sample && (
            <details>
              <summary>Sample file</summary>
              <pre className="md-sample">{preview.sample}</pre>
            </details>
          )}
        </div>
      )}
      {confirm && preview && (
        <ConfirmDialog
          title="Export to Markdown?"
          message={`Write ${preview.files} file(s) into “${folder?.label ?? ''}”? Existing files are never overwritten${preview.conflicts.length ? ` (${preview.conflicts.length} will be saved under a numbered name)` : ''}.`}
          confirmLabel="Export"
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false);
            void write();
          }}
        />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ Linux AppImage menu entry */

export function LinuxIntegrationSection() {
  const toast = useToast();
  const gid = useId();
  const [st, setSt] = useState<IntegrationStatusView | null>(null);
  const [plan, setPlan] = useState<PlannedFileView[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void call(getApi().linux.integrationStatus())
      .then(setSt)
      .catch(() => setSt(null));
  }, []);
  if (!st || st.state === 'unavailable') return null;
  const act = async (fn: () => Promise<IntegrationStatusView>, ok: string) => {
    setBusy(true);
    try {
      setSt(await fn());
      setPlan(null);
      toast.success(ok);
    } catch (e) {
      toast.error(errorOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card" aria-labelledby={`${gid}-h`}>
      <h3 id={`${gid}-h`}>Application menu (AppImage)</h3>
      <p className="muted">
        AppImages are not installed, so they don’t appear in your app menu or launcher search on their own.
        Maybe Pile can add a menu entry and icons for your user only (nothing outside your home folder). Tools
        like AppImageLauncher do the same thing.
      </p>
      <p role="status">
        {st.state === 'none' && 'Not in your application menu yet.'}
        {st.state === 'ok' && 'Maybe Pile is in your application menu.'}
        {st.state === 'moved' &&
          `The menu entry still points at ${st.currentTarget ?? 'an old location'}. Repair it to use this AppImage.`}
        {st.state === 'foreign' &&
          `${st.desktopFile ?? 'A menu entry'} exists but was not created by Maybe Pile, so it is left alone.`}
      </p>
      <div className="button-row">
        {(st.state === 'none' || st.state === 'moved') && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() =>
              void call(getApi().linux.integrationPreview())
                .then(setPlan)
                .catch((e: unknown) => toast.error(errorOf(e)))
            }
          >
            {st.state === 'moved' ? 'Repair menu entry…' : 'Add to application menu…'}
          </button>
        )}
        {(st.state === 'ok' || st.state === 'moved') && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() =>
              void act(() => call(getApi().linux.integrationRemove()), 'Removed from your application menu.')
            }
          >
            Remove from application menu
          </button>
        )}
      </div>
      {plan && (
        <div className="card">
          <h4>These files will be written</h4>
          <ul className="plain-list small">
            {plan.map((f) => (
              <li key={f.path}>
                <code className="path">{f.path}</code>
                {f.kind === 'icon' && <span className="muted"> (icon)</span>}
              </li>
            ))}
          </ul>
          {plan[0]?.content && (
            <details open>
              <summary>Contents of {plan[0].path.split('/').pop()}</summary>
              <pre className="md-sample">{plan[0].content}</pre>
            </details>
          )}
          <div className="button-row">
            <button
              type="button"
              className="button button-primary"
              disabled={busy}
              onClick={() =>
                void act(
                  () => call(getApi().linux.integrationApply()),
                  'Added to your application menu. Log out and back in if the icon is missing.',
                )
              }
            >
              Write these files
            </button>
            <button type="button" className="button" onClick={() => setPlan(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
