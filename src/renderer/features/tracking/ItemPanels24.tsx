/**
 * 2.4 Expansion Pack 3 — item page panels: Rate aspects (§1), Highlights (§2), How I
 * experienced it (§3), Resume point (§4, core for movies) and Gaps (§5). Every value is
 * shown as text (never colour alone); async results are announced through toasts
 * (live regions); spoiler-flagged highlights follow Spoiler Shield.
 */
import { useEffect, useId, useState } from 'react';
import type { ItemDetail } from '../../../shared/types';
import type { HighlightView, ItemAspectsView, LocationKind, ResumeView } from '../../../shared/views-24';
import { ratingLabel } from '../../../domain/rating';
import { adjustResume, formatResume, parseResumeInput, spokenResume } from '../../../domain/resume-point';
import { gapCountLabel } from '../../../domain/gaps';
import { call, errorOf, getApi, useAsync } from '../../app/api';
import { useApp } from '../../app/context';
import { fmtDateTime } from '../../app/strings';
import { useToast } from '../../app/toast';
import { ProgressBar, RATING_OPTIONS } from '../../components/Bits';
import { ConfirmDialog, Dialog } from '../../components/Dialog';
import { Checkbox, SelectField, TextArea, TextField } from '../../components/Fields';
import { useSpoilerShield } from '../item/Pack2Panels';
import { useCommandKeys } from '../../app/keymap';

/* ------------------------------------------------------------------ shared bits */

function RunPicker({
  runs,
  value,
  onChange,
}: {
  runs: number[];
  value: number;
  onChange: (n: number) => void;
}) {
  const id = useId();
  if (runs.length <= 1) return null;
  return (
    <div className="row">
      <label htmlFor={id}>Run</label>
      <select
        id={id}
        className="input input-inline"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {[...runs].reverse().map((n) => (
          <option key={n} value={n}>
            Run {n}
            {n === runs[runs.length - 1] ? ' (latest)' : ''}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Value as text plus a mini bar; the bar is decorative (the text carries the value). */
function MiniBar({ value }: { value: number | null }) {
  if (value === null) return <span className="muted">Not rated</span>;
  return (
    <span className="mini-bar">
      <span className="mini-bar-track" aria-hidden="true">
        <span className="mini-bar-fill" style={{ width: `${value * 10}%` }} />
      </span>
      <span>{ratingLabel(value)}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ §1 aspects */

export function AspectsPanel({
  item,
  readOnly,
  onRated,
}: {
  item: ItemDetail;
  readOnly: boolean;
  onRated: () => void;
}) {
  const app = useApp();
  const toast = useToast();
  const [run, setRun] = useState<number | null>(null);
  const q = useAsync(
    () => call(getApi().aspects.forItem({ itemId: item.id, runNumber: run })),
    [item.id, run, app.dataVersion],
  );
  const [view, setView] = useState<ItemAspectsView | null>(null);
  const v = view ?? q.data;
  useEffect(() => setView(null), [q.data]);
  if (!v) return <p className="muted">Loading…</p>;
  const set = async (aspectId: string, value: number | null) => {
    try {
      setView(
        await call(getApi().aspects.setForItem({ itemId: item.id, runNumber: v.runNumber, aspectId, value })),
      );
    } catch (e) {
      toast.error(errorOf(e));
    }
  };
  const active = v.aspects.filter((a) => !a.archived || a.value !== null);
  const showSuggestion =
    (app.settings?.tracking.aspectSuggestion ?? true) &&
    v.suggestion !== null &&
    v.runNumber === item.pass &&
    v.suggestion !== item.personal.rating &&
    !readOnly;
  return (
    <div className="aspects">
      <RunPicker runs={v.runs} value={v.runNumber} onChange={setRun} />
      {active.length === 0 ? (
        <p className="muted">
          No aspects for this type. Add some in <a href="#/settings/features">Settings → Features</a>.
        </p>
      ) : (
        <table className="table aspect-table">
          <caption className="visually-hidden">Aspect ratings for run {v.runNumber}</caption>
          <thead>
            <tr>
              <th scope="col">Aspect</th>
              <th scope="col">Rating</th>
              <th scope="col">Value</th>
            </tr>
          </thead>
          <tbody>
            {active.map((a) => (
              <tr key={a.id}>
                <th scope="row">
                  {a.name}
                  {a.archived && <span className="muted"> (archived)</span>}
                </th>
                <td>
                  <select
                    className="input input-inline"
                    aria-label={`${a.name} rating`}
                    value={a.value === null ? '' : String(a.value)}
                    disabled={readOnly}
                    onChange={(e) => void set(a.id, e.target.value === '' ? null : Number(e.target.value))}
                  >
                    {RATING_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <MiniBar value={a.value} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {showSuggestion && v.suggestion !== null && (
        <div className="notice notice-info" role="status">
          <p className="notice-content">
            {v.suggestionText ?? `Average of your aspects: ${ratingLabel(v.suggestion)}.`}
          </p>
          <button
            type="button"
            className="button button-small"
            onClick={() =>
              void call(getApi().items.setRating({ id: item.id, rating: v.suggestion }))
                .then(() => (onRated(), toast.success(`Overall rating: ${ratingLabel(v.suggestion ?? 0)}.`)))
                .catch((e: unknown) => toast.error(errorOf(e)))
            }
          >
            Use as overall rating
          </button>
        </div>
      )}
      <p className="field-hint">
        Aspects never change your overall rating unless you choose to use the suggestion.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ §2 highlights */

const LOCATION_OPTIONS: { value: LocationKind | ''; label: string }[] = [
  { value: '', label: 'No location' },
  { value: 'page', label: 'Page' },
  { value: 'chapter', label: 'Chapter' },
  { value: 'timestamp', label: 'Timestamp' },
  { value: 'episode', label: 'Episode' },
  { value: 'other', label: 'Other' },
];

export function locationText(kind: LocationKind | null, value: string | null): string | null {
  if (!kind || !value) return null;
  switch (kind) {
    case 'page':
      return `p. ${value}`;
    case 'chapter':
      return `Chapter ${value}`;
    case 'timestamp':
      return `at ${value}`;
    case 'episode':
      return `Episode ${value}`;
    default:
      return value;
  }
}

export function HighlightDialog({
  itemId,
  itemCompleted,
  initial,
  onClose,
  onSaved,
}: {
  itemId: string;
  itemCompleted: boolean;
  initial: HighlightView | null;
  onClose: () => void;
  onSaved: (h: HighlightView) => void;
}) {
  const toast = useToast();
  const [text, setText] = useState(initial?.text ?? '');
  const [kind, setKind] = useState<LocationKind | ''>(initial?.locationKind ?? '');
  const [loc, setLoc] = useState(initial?.locationValue ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [favorite, setFavorite] = useState(initial?.favorite ?? false);
  const [spoiler, setSpoiler] = useState(initial?.spoiler ?? !itemCompleted);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const textId = useId();
  const save = async () => {
    const e: Record<string, string> = {};
    if (!text.trim()) e.text = 'Enter the highlight text.';
    if (kind && !loc.trim()) e.locationValue = 'Enter where it is, or choose “No location”.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const h = await call(
        getApi().highlights.save({
          id: initial?.id ?? null,
          itemId,
          text,
          locationKind: kind || null,
          locationValue: kind ? loc : null,
          note: note.trim() ? note : null,
          favorite,
          spoiler,
        }),
      );
      onSaved(h);
    } catch (err) {
      const safe = errorOf(err);
      if (safe.fieldErrors) setErrors(safe.fieldErrors);
      else toast.error(safe);
    } finally {
      setBusy(false);
    }
  };
  useCommandKeys('dialog', { 'dialog.save': () => void save() });
  return (
    <Dialog
      title={initial ? 'Edit highlight' : 'Add highlight'}
      onClose={onClose}
      dismissible={!busy}
      initialFocusId={textId}
      footer={
        <>
          <button type="button" className="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="button button-primary" onClick={() => void save()} disabled={busy}>
            Save highlight
          </button>
        </>
      }
    >
      <TextArea
        id={textId}
        label="Highlight"
        value={text}
        onChange={setText}
        rows={5}
        maxLength={2000}
        required
        error={errors.text}
        hint={`${text.length} / 2,000 characters. Keep it to a favourite line or short passage — long excerpts of copyrighted works don't belong here.`}
      />
      <div className="row wrap">
        <SelectField label="Location" value={kind} onChange={(v) => setKind(v)} options={LOCATION_OPTIONS} />
        {kind && (
          <TextField
            label={LOCATION_OPTIONS.find((o) => o.value === kind)?.label ?? 'Where'}
            value={loc}
            onChange={setLoc}
            maxLength={80}
            error={errors.locationValue}
            placeholder={kind === 'timestamp' ? '1:12:30' : kind === 'episode' ? 'S2E4' : ''}
          />
        )}
      </div>
      <TextArea
        label="Personal note (optional)"
        value={note}
        onChange={setNote}
        rows={2}
        maxLength={2000}
        error={errors.note}
      />
      <Checkbox label="Favourite" checked={favorite} onChange={setFavorite} />
      <Checkbox
        label="Contains spoilers"
        hint="Spoiler highlights stay hidden while Spoiler Shield is on for this item."
        checked={spoiler}
        onChange={setSpoiler}
      />
      <p className="field-hint">Ctrl/⌘+S saves.</p>
    </Dialog>
  );
}

function HighlightText({ h }: { h: HighlightView }) {
  const shield = useSpoilerShield();
  const [shown, setShown] = useState(false);
  if (h.spoiler && h.shielded && !shield.revealed && !shown)
    return (
      <span className="spoiler-hidden">
        <span className="muted">Spoiler highlight hidden (Spoiler Shield).</span>{' '}
        <button type="button" className="button button-small" onClick={() => setShown(true)}>
          Reveal
        </button>
      </span>
    );
  return <q className="highlight-text">{h.text}</q>;
}

export function HighlightsPanel({
  item,
  readOnly,
  addSignal,
}: {
  item: ItemDetail;
  readOnly: boolean;
  /** Increments to open the Add dialog (the H shortcut). */
  addSignal: number;
}) {
  const app = useApp();
  const toast = useToast();
  const q = useAsync(
    () => call(getApi().highlights.forItem({ itemId: item.id })),
    [item.id, app.dataVersion],
  );
  const [editing, setEditing] = useState<HighlightView | 'new' | null>(null);
  const [moving, setMoving] = useState<HighlightView | null>(null);
  useEffect(() => {
    if (addSignal > 0 && !readOnly) setEditing('new');
  }, [addSignal, readOnly]);
  const list = q.data ?? [];
  const remove = async (h: HighlightView) => {
    try {
      const gone = await call(getApi().highlights.remove({ id: h.id }));
      q.reload();
      toast.success('Highlight deleted.', {
        label: 'Undo',
        run: () =>
          void call(getApi().highlights.restore(gone))
            .then(() => (q.reload(), toast.success('Highlight restored.')))
            .catch((e: unknown) => toast.error(errorOf(e))),
      });
    } catch (e) {
      toast.error(errorOf(e));
    }
  };
  const copy = async (h: HighlightView) => {
    try {
      const { text } = await call(
        getApi().highlights.copyText({ ids: [h.id], format: 'text', includeSpoilers: true }),
      );
      await navigator.clipboard.writeText(text);
      toast.success('Copied.');
    } catch {
      toast.error('Could not copy to the clipboard.');
    }
  };
  return (
    <div className="highlights">
      {!readOnly && (
        <button type="button" className="button" onClick={() => setEditing('new')} aria-keyshortcuts="H">
          Add highlight
        </button>
      )}
      {list.length === 0 ? (
        <p className="muted">No highlights yet. Save a favourite line, passage or moment.</p>
      ) : (
        <ul className="highlight-list">
          {list.map((h) => (
            <li key={h.id} className="highlight">
              <blockquote>
                <HighlightText h={h} />
              </blockquote>
              <p className="muted highlight-meta">
                {h.favorite && (
                  <>
                    <span aria-hidden="true">★ </span>Favourite ·{' '}
                  </>
                )}
                {locationText(h.locationKind, h.locationValue) && (
                  <>{locationText(h.locationKind, h.locationValue)} · </>
                )}
                {h.spoiler && <>Spoiler · </>}
                {fmtDateTime(h.createdAt)}
              </p>
              {h.note && !(h.spoiler && h.shielded) && <p className="highlight-note">{h.note}</p>}
              <div className="row wrap">
                <button type="button" className="button button-small" onClick={() => void copy(h)}>
                  Copy
                </button>
                {!readOnly && (
                  <>
                    <button
                      type="button"
                      className="button button-small"
                      aria-pressed={h.favorite}
                      onClick={() =>
                        void call(getApi().highlights.setFavorite({ id: h.id, favorite: !h.favorite }))
                          .then(q.reload)
                          .catch((e: unknown) => toast.error(errorOf(e)))
                      }
                    >
                      {h.favorite ? 'Unstar' : 'Star'}
                    </button>
                    <button type="button" className="button button-small" onClick={() => setEditing(h)}>
                      Edit
                    </button>
                    <button type="button" className="button button-small" onClick={() => setMoving(h)}>
                      Move…
                    </button>
                    <button
                      type="button"
                      className="button button-small button-danger"
                      onClick={() => void remove(h)}
                    >
                      Delete
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <HighlightDialog
          itemId={item.id}
          itemCompleted={item.personal.status === 'completed'}
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            q.reload();
            toast.success('Highlight saved.');
          }}
        />
      )}
      {moving && (
        <MoveHighlightDialog
          ids={[moving.id]}
          excludeId={item.id}
          onClose={() => setMoving(null)}
          onMoved={(title) => {
            setMoving(null);
            q.reload();
            toast.success(`Moved to “${title}”.`);
          }}
        />
      )}
    </div>
  );
}

export function MoveHighlightDialog({
  ids,
  excludeId,
  onClose,
  onMoved,
}: {
  ids: string[];
  excludeId: string | null;
  onClose: () => void;
  onMoved: (title: string) => void;
}) {
  const toast = useToast();
  const [text, setText] = useState('');
  const results = useAsync(
    () =>
      text.trim().length < 2
        ? Promise.resolve([])
        : call(getApi().items.query({ ...emptyQuery, text, limit: 20 })).then((p) =>
            p.items.filter((i) => i.id !== excludeId),
          ),
    [text],
  );
  return (
    <Dialog title="Move highlight to another item" onClose={onClose}>
      <TextField label="Find the item" value={text} onChange={setText} />
      <ul className="plain-list" aria-live="polite">
        {(results.data ?? []).map((i) => (
          <li key={i.id}>
            <button
              type="button"
              className="button button-small"
              onClick={() =>
                void call(getApi().highlights.move({ ids, toItemId: i.id }))
                  .then(() => onMoved(i.title))
                  .catch((e: unknown) => toast.error(errorOf(e)))
              }
            >
              {i.title}
              {i.year !== null ? ` (${i.year})` : ''}
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/** Minimal library query (the schema's defaults) for item pickers. */
export const emptyQuery = {
  text: '',
  types: [],
  statuses: [],
  tags: [],
  tagMode: 'any' as const,
  ratingMin: null,
  ratingMax: null,
  addedFrom: null,
  addedTo: null,
  sort: 'title' as const,
  direction: 'asc' as const,
  offset: 0,
  limit: 50,
  listId: null,
  upNextOnly: false,
  health: null,
  favoritesOnly: false,
  waiting: null,
  dropReasonId: null,
  aspectId: null,
  aspectMin: null,
  platformId: null,
  formatId: null,
  seenInCinema: false,
  hasGaps: false,
};

/* ------------------------------------------------------------------ §3 experience */

export function ExperiencePanel({ item, readOnly }: { item: ItemDetail; readOnly: boolean }) {
  const app = useApp();
  const toast = useToast();
  const [run, setRun] = useState<number | null>(null);
  const q = useAsync(
    () => call(getApi().experience.forItem({ itemId: item.id, runNumber: run })),
    [item.id, run, app.dataVersion],
  );
  const options = useAsync(
    () => call(getApi().experience.options({ type: item.type, includeArchived: true })),
    [item.type, app.dataVersion],
  );
  const [platform, setPlatform] = useState('');
  const [format, setFormat] = useState('');
  const [venue, setVenue] = useState('');
  useEffect(() => {
    if (!q.data) return;
    setPlatform(q.data.platformId ?? '');
    setFormat(q.data.formatId ?? '');
    setVenue(q.data.venueNote ?? '');
  }, [q.data]);
  const v = q.data;
  if (!v || !options.data) return <p className="muted">Loading…</p>;
  const opts = options.data;
  const platforms = opts.filter((o) => o.kind === 'platform' && (!o.archived || o.id === platform));
  const formats = opts.filter((o) => o.kind === 'format' && (!o.archived || o.id === format));
  const runs = Array.from({ length: item.pass }, (_, i) => i + 1);
  const save = async () => {
    try {
      await call(
        getApi().experience.setForItem({
          itemId: item.id,
          runNumber: v.runNumber,
          platformId: platform || null,
          formatId: format || null,
          venueNote: venue.trim() ? venue : null,
        }),
      );
      q.reload();
      app.bumpData();
      toast.success('Saved how you experienced it.');
    } catch (e) {
      toast.error(errorOf(e));
    }
  };
  return (
    <div className="experience">
      {v.badges.length > 0 && (
        <ul className="chip-list" aria-label="Experience badges">
          {v.badges.map((b) => (
            <li key={b} className="chip">
              <span aria-hidden="true">
                {b.startsWith('Seen') ? '🎬 ' : b.startsWith('Played') ? '🎮 ' : '📖 '}
              </span>
              {b}
            </li>
          ))}
        </ul>
      )}
      <RunPicker runs={runs} value={v.runNumber} onChange={setRun} />
      <div className="row wrap">
        {platforms.length > 0 && (
          <SelectField
            label="Platform / device"
            value={platform}
            onChange={setPlatform}
            options={[
              { value: '', label: 'Not set' },
              ...platforms.map((o) => ({ value: o.id, label: o.archived ? `${o.name} (archived)` : o.name })),
            ]}
          />
        )}
        {formats.length > 0 && (
          <SelectField
            label="Format / medium"
            value={format}
            onChange={setFormat}
            options={[
              { value: '', label: 'Not set' },
              ...formats.map((o) => ({ value: o.id, label: o.archived ? `${o.name} (archived)` : o.name })),
            ]}
          />
        )}
      </div>
      <TextField
        label="Venue or service (optional)"
        value={venue}
        onChange={setVenue}
        maxLength={120}
        hint="For example the cinema or streaming service. Private: never shared or logged."
      />
      {!readOnly && (
        <button type="button" className="button" onClick={() => void save()}>
          Save
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ §4 resume point */

export function ResumePanel({
  item,
  readOnly,
  focusSignal,
  onChanged,
}: {
  item: ItemDetail;
  readOnly: boolean;
  /** Increments to focus the time field (the R shortcut). */
  focusSignal: number;
  onChanged: () => void;
}) {
  const app = useApp();
  const toast = useToast();
  const q = useAsync(() => call(getApi().resume.get({ itemId: item.id })), [item.id, app.dataVersion]);
  const [r, setR] = useState<ResumeView | null | undefined>(undefined);
  const current = r === undefined ? q.data : r;
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [confirmReset, setConfirmReset] = useState(false);
  const inputId = useId();
  useEffect(() => setR(undefined), [q.data]);
  useEffect(() => {
    setDraft(current ? formatResume(current.seconds) : '');
  }, [current]);
  useEffect(() => {
    if (focusSignal > 0) document.getElementById(inputId)?.focus();
  }, [focusSignal, inputId]);
  if (item.type !== 'movie') return null;

  const save = async (seconds: number) => {
    try {
      const res = await call(getApi().resume.set({ itemId: item.id, seconds }));
      setR(res.resume);
      setError(undefined);
      onChanged();
      toast.success(res.resume ? res.resume.summary : `Resume point saved at ${formatResume(seconds)}.`);
      if (res.suggestion === 'in_progress')
        toast.show({
          kind: 'info',
          message: `Move “${item.meta.title}” to In Progress?`,
          action: {
            label: 'Mark In Progress',
            run: () =>
              void call(
                getApi().items.setStatus({
                  id: item.id,
                  status: 'in_progress',
                  startNewPass: false,
                  clearDateCompleted: false,
                  fillRemaining: false,
                }),
              )
                .then(() => (onChanged(), toast.success('Status: In Progress')))
                .catch((e: unknown) => toast.error(errorOf(e))),
          },
        });
    } catch (e) {
      const safe = errorOf(e);
      setError(safe.fieldErrors?.position ?? safe.message);
    }
  };
  const submit = () => {
    const p = parseResumeInput(draft);
    if (!p.ok) {
      setError(p.message);
      return;
    }
    void save(p.seconds);
  };
  const base =
    current?.seconds ??
    (parseResumeInput(draft).ok ? (parseResumeInput(draft) as { seconds: number }).seconds : 0);
  return (
    <div className="resume">
      {current ? (
        <>
          <ProgressBar percent={current.percent} label={current.summary} />
          {current.remainingSeconds !== null && (
            <p className="muted">{formatResume(current.remainingSeconds)} left</p>
          )}
          {current.beyondRuntime && (
            <p className="notice notice-warning" role="status">
              The saved position is past the current runtime (it changed after a refresh). Your position is
              kept as entered.
            </p>
          )}
        </>
      ) : (
        <p className="muted">No resume point. Save where you stopped if you watched part of it.</p>
      )}
      {!readOnly && (
        <form
          className="resume-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <TextField
            id={inputId}
            label="Paused at"
            value={draft}
            onChange={(v) => (setDraft(v), setError(undefined))}
            placeholder="1:12:30"
            hint="Examples: 1:12:30, 72:30, 72m, 1h12m, 4350s. A plain number means minutes."
            error={error}
            maxLength={20}
          />
          <div className="row wrap" role="group" aria-label="Quick adjust">
            {[-15, -5, 5, 15].map((d) => (
              <button
                key={d}
                type="button"
                className="button button-small"
                onClick={() => void save(adjustResume(base, d))}
              >
                {d > 0 ? `+${d}` : d} min
              </button>
            ))}
          </div>
          <div className="row wrap">
            <button type="submit" className="button button-primary">
              Save resume point
            </button>
            {current && (
              <button type="button" className="button" onClick={() => setConfirmReset(true)}>
                Start over
              </button>
            )}
          </div>
          {current && <p className="visually-hidden">Currently paused at {spokenResume(current.seconds)}.</p>}
        </form>
      )}
      {confirmReset && (
        <ConfirmDialog
          title="Start over?"
          message="This clears the resume point. The old position stays in the history."
          confirmLabel="Start over"
          onCancel={() => setConfirmReset(false)}
          onConfirm={() => {
            setConfirmReset(false);
            void call(getApi().resume.clear({ itemId: item.id }))
              .then(() => (setR(null), onChanged(), toast.success('Resume point cleared.')))
              .catch((e: unknown) => toast.error(errorOf(e)));
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ §5 gaps */

export function jumpToEpisode(episodeId: string): void {
  const el = document.getElementById(`ep-${episodeId}`);
  if (!el) return;
  const d = el.closest('details');
  if (d && !d.open) d.open = true;
  el.scrollIntoView({ block: 'center' });
  el.focus();
}

export function GapBadge({ count, linked = true }: { count: number; linked?: boolean }) {
  if (count <= 0) return null;
  const body = (
    <>
      <span aria-hidden="true">◌ </span>
      {gapCountLabel(count)}
    </>
  );
  if (!linked) return <span className="badge badge-gaps">{body}</span>;
  return (
    <a
      className="badge badge-gaps"
      href="#sec-gaps"
      onClick={(e) => {
        e.preventDefault();
        const el = document.getElementById('sec-gaps');
        el?.scrollIntoView({ block: 'start' });
        el?.focus();
      }}
    >
      {body}
    </a>
  );
}

export function GapsPanel({
  item,
  readOnly,
  onChanged,
}: {
  item: ItemDetail;
  readOnly: boolean;
  onChanged: () => void;
}) {
  const app = useApp();
  const toast = useToast();
  const q = useAsync(() => call(getApi().gaps.forItem({ itemId: item.id })), [item.id, app.dataVersion]);
  const v = q.data;
  if (!v) return <p className="muted">Loading…</p>;
  const act = async (p: Promise<unknown>, done: string) => {
    try {
      await call(p as never);
      q.reload();
      onChanged();
      toast.success(done);
    } catch (e) {
      toast.error(errorOf(e));
    }
  };
  return (
    <div className="gaps">
      {v.noData && v.gaps.length === 0 ? (
        <p className="muted">There is no episode or series data to compare yet.</p>
      ) : v.gaps.length === 0 ? (
        <p>
          <span aria-hidden="true">✓ </span>No gaps — you're caught up.
        </p>
      ) : (
        <ul className="gap-list">
          {v.gaps.map((g) => (
            <li key={g.key} className="gap">
              <span className="gap-label">
                <span aria-hidden="true">◌ </span>
                {g.label}
              </span>
              {!readOnly && (
                <span className="row wrap">
                  {g.episodeIds.length > 0 && (
                    <>
                      <button
                        type="button"
                        className="button button-small"
                        onClick={() =>
                          void act(
                            getApi().gaps.resolve({ itemId: item.id, key: g.key, action: 'watched' }),
                            `Marked watched: ${g.label}.`,
                          )
                        }
                      >
                        Mark watched
                      </button>
                      <button
                        type="button"
                        className="button button-small"
                        onClick={() =>
                          void act(
                            getApi().gaps.resolve({ itemId: item.id, key: g.key, action: 'skipped' }),
                            `Marked skipped: ${g.label}.`,
                          )
                        }
                      >
                        Mark skipped
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="button button-small"
                    onClick={() =>
                      void act(
                        getApi().gaps.dismiss({ itemId: item.id, key: g.key, dismissed: true }),
                        `Dismissed: ${g.label}.`,
                      )
                    }
                  >
                    Dismiss
                  </button>
                  {g.episodeId ? (
                    <button
                      type="button"
                      className="button button-small"
                      onClick={() => jumpToEpisode(g.episodeId ?? '')}
                    >
                      Jump to episode
                    </button>
                  ) : g.kind === 'series' && g.itemId !== item.id ? (
                    <a className="button button-small" href={`#/item/${g.itemId}`}>
                      Open
                    </a>
                  ) : null}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {v.dismissed.length > 0 && (
        <details>
          <summary>Dismissed ({v.dismissed.length})</summary>
          <ul className="plain-list">
            {v.dismissed.map((d) => (
              <li key={d.key}>
                {d.label}{' '}
                {!readOnly && (
                  <button
                    type="button"
                    className="button button-small"
                    onClick={() =>
                      void act(
                        getApi().gaps.dismiss({ itemId: item.id, key: d.key, dismissed: false }),
                        `Restored: ${d.label}.`,
                      )
                    }
                  >
                    Restore
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
