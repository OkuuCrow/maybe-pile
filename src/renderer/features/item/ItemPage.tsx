import { useEffect, useRef, useState } from 'react';
import type { Status } from '../../../shared/enums';
import type { ItemDetail, MutationOutcome, StatusSuggestion } from '../../../shared/types';
import type { MetadataField } from '../../../shared/schemas';
import { ApiError, call, errorOf, getApi, useAsync } from '../../app/api';
import { useApp } from '../../app/context';
import { S, fmtDateTime, fmtPartialDate, statusLabel, typeLabel } from '../../app/strings';
import { useToast } from '../../app/toast';
import { FIELDS_BY_TYPE, FIELD_LABELS, displayValue, releaseDateLabel } from '../../../domain/metadata';
import { planStatusChange } from '../../../domain/status-rules';
import {
  Cover,
  ErrorBox,
  Loading,
  ProgressBar,
  RATING_OPTIONS,
  STATUS_OPTIONS,
  StatusBadge,
  TypeBadge,
} from '../../components/Bits';
import { ConfirmDialog, Dialog } from '../../components/Dialog';
import { Checkbox } from '../../components/Fields';
import { IconRefresh } from '../../components/Icons';
import { ItemForm, type ItemFormValue } from './ItemForm';
import { ProgressPanel } from './ProgressPanels';
import { HistoryPanel } from './HistoryPanel';
import { RefreshDialog } from './RefreshDialog';
import { LinksPanel } from './LinksPanel';
import { SeriesPanel } from './SeriesPanel';
import { ItemBackdrop, ItemQuickPanel, MoreDetails, Pack21Panels } from './ItemPanels21';
import { emitCompleted } from '../simple/QuickActions';
import { AddToListDialog } from '../lists/ListsPage';
import { SnoozeDialog } from '../health/HealthPage';
import {
  ArtworkPickerDialog,
  ArtworkSlotsPanel,
  AvailabilityPanel,
  MoodsPanel,
  PileTimePanel,
  PrefsPanel,
  RelationsPanel,
  RunsPanel,
  SessionsPanel,
  SpoilerShieldContext,
  SpoilerText,
  StreamingPanel,
  ValuePanel,
} from './Pack2Panels';
import type { ItemPrefsView } from '../../../shared/types';
import { DropReasonsLine, FavoriteToggle, FinishByLine, WaitingPanel, toggleFavorites } from '../polish/item';
import { isTypingTarget } from '../../app/shortcuts';
import { ratingForKey } from '../../../domain/polish';
import { ratingLabel } from '../../../domain/rating';
import { isShown, labelFor } from '../../../shared/feature-registry';
import { useCommandKeys } from '../../app/keymap';
import {
  AspectsPanel,
  ExperiencePanel,
  GapBadge,
  GapsPanel,
  HighlightsPanel,
  ResumePanel,
} from '../tracking/ItemPanels24';

/**
 * §3.4 number keys rate (never while typing); 2.4 §8 remappable item commands: favorite,
 * add highlight, set resume point (defaults F / H / R).
 */
function ItemKeys({
  item,
  onChanged,
  onAddHighlight,
  onResume,
}: {
  item: ItemDetail;
  onChanged: () => void;
  onAddHighlight: (() => void) | null;
  onResume: (() => void) | null;
}) {
  const app = useApp();
  const toast = useToast();
  const ref = useRef({ item, onChanged });
  ref.current = { item, onChanged };
  const readOnly = app.info?.readOnly ?? false;
  const enabled = (app.settings?.polish.numberKeyRating ?? true) && !readOnly;
  const handlers: Record<string, () => void> = {};
  if (!readOnly) {
    handlers['item.favorite'] = () => void toggleFavorites([item.id], !item.favorite, toast, onChanged);
    if (onAddHighlight) handlers['item.addHighlight'] = onAddHighlight;
    if (onResume) handlers['item.resumePoint'] = onResume;
  }
  useCommandKeys('item', handlers);
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const { item: it, onChanged: done } = ref.current;
      const r = ratingForKey(e.code, e.shiftKey);
      if (!r || r.rating === it.personal.rating) return;
      e.preventDefault();
      const prev = it.personal.rating;
      void call(getApi().items.setRating({ id: it.id, rating: r.rating }))
        .then(() => {
          done();
          toast.success(r.rating === null ? 'Rating cleared.' : `Rated ${ratingLabel(r.rating)}.`, {
            label: 'Undo',
            run: () => void call(getApi().items.setRating({ id: it.id, rating: prev })).then(done),
          });
        })
        .catch((err: unknown) => toast.error(errorOf(err)));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, toast]);
  return null;
}

export function ItemPage({ id }: { id: string }) {
  useCompletionWatcher(id);
  const app = useApp();
  const toast = useToast();
  const q = useAsync(() => call(getApi().items.get({ id })), [id, app.dataVersion]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<ReturnType<typeof errorOf> | null>(null);
  const [suggestions, setSuggestions] = useState<StatusSuggestion[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [statusDialog, setStatusDialog] = useState<{
    to: Status;
    confirmations: string[];
    offerFill: boolean;
  } | null>(null);
  const [refreshOpen, setRefreshOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const [historyTick, setHistoryTick] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const prefsQ = useAsync(() => call(getApi().itemExtras.prefs({ itemId: id })), [id, app.dataVersion]);
  const [prefsOverride, setPrefsOverride] = useState<ItemPrefsView | null>(null);
  const prefs = prefsOverride ?? prefsQ.data;
  const readOnly = app.info?.readOnly ?? false;
  const [highlightSignal, setHighlightSignal] = useState(0);
  const [resumeSignal, setResumeSignal] = useState(0);
  const [gapTick, setGapTick] = useState(0);
  const gapsQ = useAsync(() => call(getApi().gaps.forItem({ itemId: id })), [id, app.dataVersion, gapTick]);

  if (q.loading && !q.data) return <Loading />;
  if (q.error) {
    return (
      <div className="page">
        <ErrorBox error={q.error} onRetry={q.reload} />
        <a href="#/library">Back to library</a>
      </div>
    );
  }
  const item = q.data;
  if (!item) return null;
  const showResume = item.type === 'movie' && isShown('item.resumePoint', app.level);

  /** Applies a mutation outcome from main: new item state, plus any status suggestions to show. */
  const applyOutcome = (o: MutationOutcome) => {
    const started = item.personal.status !== 'in_progress' && o.item.personal.status === 'in_progress';
    if (started && o.item.upNextPosition !== null) {
      // Starting an Up Next item offers (never forces) removing it from the shelf.
      toast.show({
        kind: 'info',
        message: `“${o.item.meta.title}” is in progress. Keep it on Up Next?`,
        action: {
          label: 'Remove from Up Next',
          run: () =>
            void call(getApi().items.setUpNext({ id: o.item.id, queued: false }))
              .then((d) => (q.setData(d), app.bumpData()))
              .catch((e: unknown) => toast.error(errorOf(e))),
        },
      });
    }
    q.setData(o.item);
    setSuggestions(o.suggestions);
    setHistoryTick((t) => t + 1);
    for (const a of o.applied) toast.success(`Status changed to ${statusLabel(a.status)} automatically.`);
    app.bumpData();
  };
  const run = async (fn: () => Promise<MutationOutcome | ItemDetail>, ok?: string) => {
    try {
      const r = await fn();
      if ('item' in r && 'suggestions' in r) applyOutcome(r);
      else {
        q.setData(r);
        app.bumpData();
      }
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error(errorOf(e));
    }
  };

  const startStatusChange = (to: Status) => {
    const plan = planStatusChange(
      {
        type: item.type,
        status: item.personal.status,
        dateStarted: item.personal.dateStarted,
        dateCompleted: item.personal.dateCompleted,
        pass: item.pass,
      },
      { status: to, startNewPass: false, clearDateCompleted: false },
      '',
    );
    if (!plan.changed) return;
    const offerFill = plan.offerFillRemaining && !item.progress.isComplete;
    if (plan.confirmations.length > 0 || offerFill)
      setStatusDialog({ to, confirmations: plan.confirmations, offerFill });
    else
      void run(
        () =>
          call(
            getApi().items.setStatus({
              id: item.id,
              status: to,
              startNewPass: false,
              clearDateCompleted: false,
              fillRemaining: false,
            }),
          ),
        `Status: ${statusLabel(to)}`,
      );
  };

  const save = async (v: ItemFormValue) => {
    setBusy(true);
    setServerError(null);
    try {
      const updated = await call(getApi().items.update({ id: item.id, meta: v.meta, personal: v.personal }));
      q.setData(updated);
      setEditing(false);
      app.bumpData();
      toast.success('Saved.');
    } catch (e) {
      setServerError(e instanceof ApiError ? e.safe : errorOf(e));
    } finally {
      setBusy(false);
    }
  };

  const doDelete = async () => {
    setConfirmDelete(false);
    try {
      await call(getApi().items.remove({ ids: [item.id] }));
      app.bumpData();
      app.navigate({ name: 'library' });
      toast.show({
        kind: 'success',
        message: `Deleted “${item.meta.title}”.`,
        action: {
          label: 'Undo',
          run: () =>
            void call(getApi().items.undoRemove({ ids: [item.id] })).then(
              () => (app.bumpData(), app.navigate({ name: 'item', id: item.id })),
            ),
        },
      });
    } catch (e) {
      toast.error(errorOf(e));
    }
  };

  if (editing) {
    return (
      <div className="page">
        <h1>Edit “{item.meta.title}”</h1>
        <ItemForm
          mode="edit"
          initial={{ type: item.type, meta: item.meta, personal: item.personal, seasons: [], milestones: [] }}
          submitLabel="Save changes"
          busy={busy}
          serverError={serverError}
          onSubmit={(v) => void save(v)}
          onCancel={() => (setEditing(false), setServerError(null))}
        />
      </div>
    );
  }

  const hasSource = item.sources.length > 0;
  return (
    <div className="page item-page">
      <ItemBackdrop item={item} artHidden={false} />
      <nav aria-label="Breadcrumb" className="breadcrumb">
        <a href="#/library">{S.nav.library}</a> <span aria-hidden="true">›</span>{' '}
        <span aria-current="page">{item.meta.title}</span>
      </nav>
      <div className="item-hero">
        <div className="item-cover">
          <Cover url={item.artwork?.fullUrl ?? null} title={item.meta.title} type={item.type} size="large" />
          {!readOnly && (
            <div className="row wrap">
              <button type="button" className="button button-small" onClick={() => setPickerOpen(true)}>
                Artwork…
              </button>
              <button
                type="button"
                className="button button-small"
                onClick={() =>
                  void run(
                    async () => (await call(getApi().artwork.chooseLocal({ itemId: item.id }))) ?? item,
                    'Image updated.',
                  )
                }
              >
                {item.artwork ? 'Use my own image…' : 'Add my own image…'}
              </button>
              {item.artwork && (
                <button
                  type="button"
                  className="button button-small"
                  onClick={() =>
                    void run(() => call(getApi().artwork.remove({ itemId: item.id })), 'Image removed.')
                  }
                >
                  Remove image
                </button>
              )}
              {item.artwork?.source === 'remote' && (
                <button
                  type="button"
                  className="button button-small"
                  onClick={() =>
                    void run(
                      () => call(getApi().artwork.retry({ itemId: item.id })),
                      'Artwork saved for offline use.',
                    )
                  }
                >
                  Save offline copy
                </button>
              )}
            </div>
          )}
        </div>
        <div className="item-summary">
          <div className="row wrap item-title-row">
            <h1>{item.meta.title}</h1>
            {!readOnly && (
              <FavoriteToggle
                itemId={item.id}
                title={item.meta.title}
                favorite={!!item.favorite}
                onChange={() =>
                  void call(getApi().items.get({ id: item.id })).then((d) => (q.setData(d), app.bumpData()))
                }
              />
            )}
          </div>
          <ItemKeys
            item={item}
            onChanged={() =>
              void call(getApi().items.get({ id: item.id })).then((d) => (q.setData(d), app.bumpData()))
            }
            onAddHighlight={
              isShown('item.highlights', app.level) ? () => setHighlightSignal((n) => n + 1) : null
            }
            onResume={showResume ? () => setResumeSignal((n) => n + 1) : null}
          />
          {item.meta.altTitles.length > 0 && (
            <p className="muted">Also known as: {item.meta.altTitles.join(' · ')}</p>
          )}
          <p className="item-meta">
            <TypeBadge type={item.type} />
            {item.meta.releaseDate && <span>{fmtPartialDate(item.meta.releaseDate)}</span>}
            {item.meta.creators.slice(0, 3).map((c) => (
              <span key={`${c.role}${c.name}`} className="muted">
                {c.name}
              </span>
            ))}
          </p>
          <div className="row wrap">
            <div className="field field-inline">
              <label htmlFor="item-status">Status</label>
              <select
                id="item-status"
                className="input input-inline"
                value={item.personal.status}
                disabled={readOnly}
                onChange={(e) => startStatusChange(e.target.value as Status)}
              >
                {STATUS_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <StatusBadge status={item.personal.status} />
            <div className="field field-inline">
              <label htmlFor="item-rating">Rating</label>
              <select
                id="item-rating"
                className="input input-inline"
                value={item.personal.rating === null ? '' : String(item.personal.rating)}
                disabled={readOnly}
                onChange={(e) =>
                  void run(
                    () =>
                      call(
                        getApi().items.setRating({
                          id: item.id,
                          rating: e.target.value === '' ? null : Number(e.target.value),
                        }),
                      ),
                    'Rating saved.',
                  )
                }
              >
                {RATING_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <ProgressBar percent={item.progress.percent} label={item.progress.label} />
          {isShown('item.gapBadge', app.level) && (
            <GapBadge count={gapsQ.data?.gaps.length ?? 0} linked={isShown('item.gaps', app.level)} />
          )}
          {item.personal.status !== 'completed' && <FinishByLine itemId={item.id} />}
          <DropReasonsLine itemId={item.id} title={item.meta.title} status={item.personal.status} />
          {(item.lists.length > 0 || item.snoozedUntil || item.goneFromSources.length > 0) && (
            <ul className="chip-list item-badges" aria-label="Collections and status notes">
              {item.lists.map((l) => (
                <li key={l.id}>
                  <a className="chip chip-link" href={`#/list/${l.id}`}>
                    <span aria-hidden="true">☰ </span>List: {l.name}
                  </a>
                </li>
              ))}
              {item.snoozedUntil && (
                <li className="badge badge-snoozed">
                  <span aria-hidden="true">⏾ </span>Snoozed until {fmtPartialDate(item.snoozedUntil)}
                </li>
              )}
              {item.goneFromSources.map((label) => (
                <li key={label} className="badge">
                  <span aria-hidden="true">ⓘ </span>Not in {label} anymore
                </li>
              ))}
            </ul>
          )}
          {item.pass > 1 && <p className="muted">Run {item.pass} (re-watch / re-read / replay)</p>}
          <dl className="dates">
            <div>
              <dt>Added</dt>
              <dd>{fmtPartialDate(item.personal.dateAdded)}</dd>
            </div>
            <div>
              <dt>Started</dt>
              <dd>{fmtPartialDate(item.personal.dateStarted)}</dd>
            </div>
            <div>
              <dt>Completed</dt>
              <dd>{fmtPartialDate(item.personal.dateCompleted)}</dd>
            </div>
          </dl>
          {!readOnly && (
            <div className="row wrap">
              <button type="button" className="button button-primary" onClick={() => setEditing(true)}>
                Edit details
              </button>
              {(item.upNextPosition !== null ||
                (item.personal.status !== 'completed' && item.personal.status !== 'dropped')) && (
                <button
                  type="button"
                  className="button"
                  aria-pressed={item.upNextPosition !== null}
                  onClick={() =>
                    void run(
                      () =>
                        call(getApi().items.setUpNext({ id: item.id, queued: item.upNextPosition === null })),
                      item.upNextPosition === null ? 'Added to Up Next.' : 'Removed from Up Next.',
                    )
                  }
                >
                  {item.upNextPosition === null
                    ? 'Add to Up Next'
                    : `Up Next #${item.upNextPosition + 1} — remove`}
                </button>
              )}
              <button type="button" className="button" onClick={() => setListOpen(true)}>
                Add to list…
              </button>
              {item.snoozedUntil ? (
                <button
                  type="button"
                  className="button"
                  onClick={() =>
                    void call(getApi().health.unsnooze({ ids: [item.id] }))
                      .then(() => (q.reload(), app.bumpData(), toast.success('Snooze removed.')))
                      .catch((e: unknown) => toast.error(errorOf(e)))
                  }
                >
                  Wake (snoozed until {fmtPartialDate(item.snoozedUntil)})
                </button>
              ) : (
                <button type="button" className="button" onClick={() => setSnoozeOpen(true)}>
                  Snooze…
                </button>
              )}
              {hasSource && (
                <button type="button" className="button" onClick={() => setRefreshOpen(true)}>
                  <IconRefresh /> Refresh metadata…
                </button>
              )}
              <button type="button" className="button button-danger" onClick={() => setConfirmDelete(true)}>
                Delete…
              </button>
            </div>
          )}
        </div>
      </div>

      {listOpen && (
        <AddToListDialog itemIds={[item.id]} onClose={() => setListOpen(false)} onDone={q.reload} />
      )}
      {snoozeOpen && (
        <SnoozeDialog
          count={1}
          title={item.meta.title}
          onCancel={() => setSnoozeOpen(false)}
          onSnooze={(until) => {
            setSnoozeOpen(false);
            void call(getApi().health.snooze({ ids: [item.id], until }))
              .then(
                () => (q.reload(), app.bumpData(), toast.success(`Snoozed until ${fmtPartialDate(until)}.`)),
              )
              .catch((e: unknown) => toast.error(errorOf(e)));
          }}
        />
      )}

      {suggestions.length > 0 && (
        <div className="suggestions" role="status">
          {suggestions.map((s) => (
            <div key={s.kind} className="notice notice-info">
              <p className="notice-content">{s.message}</p>
              <button
                type="button"
                className="button button-primary button-small"
                onClick={() =>
                  void run(
                    () => call(getApi().items.acceptSuggestion({ id: item.id, suggestion: s })),
                    `Status: ${statusLabel(s.status)}`,
                  )
                }
              >
                Mark {statusLabel(s.status)}
              </button>
              <button
                type="button"
                className="button button-small"
                onClick={() => setSuggestions((xs) => xs.filter((x) => x !== s))}
              >
                Not now
              </button>
            </div>
          ))}
        </div>
      )}

      <SpoilerShieldContext.Provider
        value={{ active: prefs?.shieldActive ?? false, revealed, reveal: () => setRevealed(true) }}
      >
        {prefs?.shieldActive && !revealed && (
          <div className="notice notice-info" role="status">
            <p className="notice-content">
              <span aria-hidden="true">🛡 </span>Spoiler Shield is on: titles of episodes after your next one
              are hidden.
            </p>
            <button type="button" className="button button-small" onClick={() => setRevealed(true)}>
              Reveal everything on this page
            </button>
          </div>
        )}
        <div className="item-columns">
          <div className="item-main">
            <ItemQuickPanel item={item} readOnly={readOnly} />
            {!readOnly && <WaitingPanel itemId={item.id} status={item.personal.status} />}
            <section className="card" aria-labelledby="sec-progress">
              <h2 id="sec-progress">{S.item.progress}</h2>
              <ProgressPanel item={item} readOnly={readOnly} onOutcome={applyOutcome} />
            </section>
            {showResume && (
              <section className="card" aria-labelledby="sec-resume">
                <h2 id="sec-resume">{labelFor('item.resumePoint', app.level)}</h2>
                <ResumePanel
                  item={item}
                  readOnly={readOnly}
                  focusSignal={resumeSignal}
                  onChanged={() => (q.reload(), setHistoryTick((t) => t + 1))}
                />
              </section>
            )}
            {isShown('item.gaps', app.level) &&
              (item.type === 'tv' || item.type === 'anime' || (gapsQ.data?.gaps.length ?? 0) > 0) && (
                <section className="card" id="sec-gaps" aria-labelledby="sec-gaps-h" tabIndex={-1}>
                  <h2 id="sec-gaps-h">Gaps</h2>
                  <GapsPanel
                    item={item}
                    readOnly={readOnly}
                    onChanged={() => (setGapTick((t) => t + 1), q.reload())}
                  />
                </section>
              )}
            {isShown('item.aspects', app.level) && (
              <section className="card" aria-labelledby="sec-aspects">
                <h2 id="sec-aspects">Rate aspects</h2>
                <AspectsPanel item={item} readOnly={readOnly} onRated={() => q.reload()} />
              </section>
            )}
            {isShown('item.experience', app.level) && (
              <section className="card" aria-labelledby="sec-experience">
                <h2 id="sec-experience">How I experienced it</h2>
                <ExperiencePanel item={item} readOnly={readOnly} />
              </section>
            )}
            {isShown('item.highlights', app.level) && (
              <section className="card" aria-labelledby="sec-highlights">
                <h2 id="sec-highlights">Highlights</h2>
                <HighlightsPanel item={item} readOnly={readOnly} addSignal={highlightSignal} />
              </section>
            )}
            <MoreDetails label="History">
              <section className="card" aria-labelledby="sec-history">
                <h2 id="sec-history">{S.item.history}</h2>
                <HistoryPanel item={item} readOnly={readOnly} tick={historyTick} onOutcome={applyOutcome} />
              </section>
            </MoreDetails>
            <section className="card" aria-labelledby="sec-notes">
              <h2 id="sec-notes">{S.item.notes}</h2>
              {item.personal.notes ? (
                <p className="notes">
                  {prefs?.notesSpoiler && !revealed ? (
                    <SpoilerTextAlways text={item.personal.notes} />
                  ) : (
                    item.personal.notes
                  )}
                </p>
              ) : (
                <p className="muted">No notes yet.</p>
              )}
              {item.personal.tags.length > 0 && (
                <div className="row wrap">
                  <ul className="chip-list" aria-label="Tags">
                    {item.personal.tags.map((t) => (
                      <li key={t} className="chip">
                        {t}
                      </li>
                    ))}
                  </ul>
                  {isShown('nav.tags', app.level) && (
                    <a className="button button-small" href="#/tags">
                      Manage tags
                    </a>
                  )}
                </div>
              )}
              {item.customFields.some((c) => c.value !== null) && (
                <dl className="details-list">
                  {item.customFields
                    .filter((c) => c.value !== null)
                    .map((c) => (
                      <div key={c.defId}>
                        <dt>{c.name}</dt>
                        <dd>{typeof c.value === 'boolean' ? (c.value ? 'Yes' : 'No') : String(c.value)}</dd>
                      </div>
                    ))}
                </dl>
              )}
            </section>
            <MoreDetails>
              <Pack21Panels item={item} readOnly={readOnly} />
              <section className="card" aria-labelledby="sec-time">
                <h2 id="sec-time">Time</h2>
                <PileTimePanel item={item} readOnly={readOnly} />
                <h3>Sessions</h3>
                <SessionsPanel item={item} readOnly={readOnly} />
              </section>
              <section className="card" aria-labelledby="sec-runs">
                <h2 id="sec-runs">Runs</h2>
                <RunsPanel item={item} />
              </section>
              <section className="card" aria-labelledby="sec-series2">
                <h2 id="sec-series2">Series &amp; related</h2>
                <RelationsPanel item={item} readOnly={readOnly} />
              </section>
            </MoreDetails>
          </div>
          <div className="item-side">
            <MoreDetails label="Details, artwork and sources">
              <section className="card" aria-labelledby="sec-moods">
                <h2 id="sec-moods">Moods</h2>
                <MoodsPanel item={item} readOnly={readOnly} />
              </section>
              <section className="card" aria-labelledby="sec-details">
                <h2 id="sec-details">{S.item.details}</h2>
                <DetailsList item={item} />
              </section>
              <section className="card" aria-labelledby="sec-links">
                <h2 id="sec-links">{S.item.links}</h2>
                <LinksPanel item={item} />
              </section>
              {item.type === 'book' && (
                <section className="card" aria-labelledby="sec-series">
                  <h2 id="sec-series">Series</h2>
                  <SeriesPanel
                    item={item}
                    readOnly={readOnly}
                    onChange={() => (q.reload(), app.bumpData())}
                  />
                </section>
              )}
              {item.type === 'anime' && (
                <section className="card" aria-labelledby="sec-streaming">
                  <h2 id="sec-streaming">Where to watch (from data sources)</h2>
                  <StreamingPanel item={item} />
                </section>
              )}
              <section className="card" aria-labelledby="sec-own">
                <h2 id="sec-own">Ownership &amp; access</h2>
                <AvailabilityPanel item={item} readOnly={readOnly} />
                <h3>Purchases</h3>
                <ValuePanel item={item} readOnly={readOnly} />
              </section>
              <section className="card" aria-labelledby="sec-art">
                <h2 id="sec-art">Artwork</h2>
                <ArtworkSlotsPanel
                  item={item}
                  readOnly={readOnly}
                  onChanged={() => (q.reload(), app.bumpData())}
                />
              </section>
              <section className="card" aria-labelledby="sec-prefs">
                <h2 id="sec-prefs">Preferences</h2>
                <PrefsPanel item={item} readOnly={readOnly} prefs={prefs} onChange={setPrefsOverride} />
              </section>
              <section className="card" aria-labelledby="sec-source">
                <h2 id="sec-source">{S.item.source}</h2>
                <SourcePanel item={item} />
              </section>
            </MoreDetails>
          </div>
        </div>
      </SpoilerShieldContext.Provider>
      {pickerOpen && (
        <ArtworkPickerDialog
          item={item}
          initialSlot="cover"
          onClose={() => setPickerOpen(false)}
          onChosen={() => (q.reload(), app.bumpData())}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          title={`Delete “${item.meta.title}”?`}
          destructive
          confirmLabel="Delete item"
          message={
            <>
              <p>
                This removes the {typeLabel(item.type).toLowerCase()} <strong>{item.meta.title}</strong> from
                your library, including:
              </p>
              <ul>
                <li>
                  its progress history
                  {item.type === 'tv' || item.type === 'anime' ? ' and episode checkmarks' : ''}
                  {item.type === 'movie' ? ' and viewing history' : ''}
                </li>
                <li>your notes, rating, tags and custom fields</li>
                <li>{item.artwork ? 'its cached/added artwork' : 'any artwork'}</li>
              </ul>
              <p>You can undo this for a few seconds afterwards.</p>
            </>
          }
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => void doDelete()}
        />
      )}
      {statusDialog && (
        <StatusChangeDialog
          item={item}
          to={statusDialog.to}
          confirmations={statusDialog.confirmations}
          offerFill={statusDialog.offerFill}
          onCancel={() => setStatusDialog(null)}
          onConfirm={(opts) => {
            setStatusDialog(null);
            void run(
              () => call(getApi().items.setStatus({ id: item.id, status: statusDialog.to, ...opts })),
              `Status: ${statusLabel(statusDialog.to)}`,
            );
          }}
        />
      )}
      {refreshOpen && (
        <RefreshDialog
          item={item}
          onClose={() => setRefreshOpen(false)}
          onApplied={(it) => (q.setData(it), app.bumpData(), setHistoryTick((t) => t + 1))}
        />
      )}
    </div>
  );
}

function StatusChangeDialog({
  item,
  to,
  confirmations,
  offerFill,
  onCancel,
  onConfirm,
}: {
  item: ItemDetail;
  to: Status;
  confirmations: string[];
  offerFill: boolean;
  onCancel: () => void;
  onConfirm: (o: { startNewPass: boolean; clearDateCompleted: boolean; fillRemaining: boolean }) => void;
}) {
  const [newPass, setNewPass] = useState(true);
  const [clearDate, setClearDate] = useState(false);
  const [fill, setFill] = useState(false);
  const verb =
    item.type === 'movie' || item.type === 'tv' || item.type === 'anime'
      ? 're-watch'
      : item.type === 'book'
        ? 're-read'
        : 'replay';
  return (
    <Dialog
      title={`Change status to ${statusLabel(to)}`}
      onClose={onCancel}
      size="small"
      footer={
        <>
          <button type="button" className="button" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() =>
              onConfirm({
                startNewPass: confirmations.includes('newPass') && newPass,
                clearDateCompleted: clearDate,
                fillRemaining: fill,
              })
            }
          >
            Change status
          </button>
        </>
      }
    >
      {confirmations.includes('newPass') && (
        <>
          <p>This item is Completed. Moving it back to In Progress keeps all history.</p>
          <Checkbox
            label={`Start a new ${verb} (run ${item.pass + 1})`}
            hint={
              item.type === 'tv' || item.type === 'anime'
                ? 'Episode checkmarks start fresh for the new pass; earlier history is kept.'
                : 'Progress for the new pass starts fresh; earlier history is kept.'
            }
            checked={newPass}
            onChange={setNewPass}
          />
          <Checkbox
            label={`Clear the completed date (${fmtPartialDate(item.personal.dateCompleted)})`}
            checked={clearDate}
            onChange={setClearDate}
          />
        </>
      )}
      {offerFill && (
        <Checkbox
          label={
            item.type === 'movie'
              ? 'Also log a viewing for today'
              : item.type === 'tv' || item.type === 'anime'
                ? 'Also mark all remaining episodes watched'
                : item.type === 'book'
                  ? 'Also record the book as fully read'
                  : 'Also set progress to complete (percentage or final milestone)'
          }
          checked={fill}
          onChange={setFill}
        />
      )}
    </Dialog>
  );
}

function DetailsList({ item }: { item: ItemDetail }) {
  const fields = FIELDS_BY_TYPE[item.type].filter(
    (f) => f !== 'title' && f !== 'altTitles' && f !== 'externalIds',
  );
  const hasAny = fields.some((f) => {
    const v = item.meta[f];
    return v !== null && !(Array.isArray(v) && v.length === 0);
  });
  if (!hasAny) return <p className="muted">No details yet. Use “Edit details” to add some.</p>;
  return (
    <dl className="details-list">
      {fields.map((f: MetadataField) => {
        const prov = item.provenance[f];
        const v = item.meta[f];
        if (v === null || (Array.isArray(v) && v.length === 0)) return null;
        return (
          <div key={f}>
            <dt>
              {f === 'releaseDate' ? releaseDateLabel(item.type) : FIELD_LABELS[f]}
              {prov && (
                <span
                  className={`prov prov-${prov.origin}`}
                  title={`Last set ${fmtDateTime(prov.updatedAt)}`}
                >
                  {prov.origin === 'provider'
                    ? `from ${prov.providerId ?? 'provider'}`
                    : prov.origin === 'user'
                      ? 'edited by you'
                      : 'entered by you'}
                </span>
              )}
            </dt>
            <dd className={f === 'description' ? 'notes' : undefined}>
              {f === 'releaseDate' || f === 'lastAirDate' ? fmtPartialDate(v as string) : displayValue(f, v)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function SourcePanel({ item }: { item: ItemDetail }) {
  const providers = useAsync(() => call(getApi().providers.list()), []);
  const audit = useAsync(() => call(getApi().items.audit({ id: item.id })), [item.updatedAt]);
  if (item.sources.length === 0) return <p className="muted">Entered manually. No online source.</p>;
  return (
    <>
      <ul className="plain-list">
        {item.sources.map((s) => {
          const p = providers.data?.find((x) => x.id === s.providerId);
          return (
            <li key={s.providerId}>
              <strong>{p?.displayName ?? s.providerId}</strong> · fetched {fmtDateTime(s.fetchedAt)}
              {p && <p className="attribution">{p.attribution.text}</p>}
            </li>
          );
        })}
      </ul>
      {audit.data && audit.data.length > 0 && (
        <details>
          <summary>Metadata change log ({audit.data.length})</summary>
          <ul className="plain-list">
            {audit.data.map((a) => (
              <li key={a.id}>
                {fmtDateTime(a.at)} —{' '}
                {a.action === 'refresh' ? 'Refreshed' : a.action === 'import' ? 'Imported' : 'Created'}
                {a.providerId ? ` from ${a.providerId}` : ''}
                {a.changes.length > 0
                  ? `: ${a.changes.map((c) => c.field).join(', ')}`
                  : a.action === 'refresh'
                    ? ': no changes applied'
                    : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** Notes marked as spoilers: always hidden behind a Reveal button until revealed. */
function SpoilerTextAlways({ text }: { text: string }) {
  const [shown, setShown] = useState(false);
  if (shown) return <>{text}</>;
  return (
    <span className="spoiler-hidden">
      <span className="muted">These notes contain spoilers.</span>{' '}
      <button type="button" className="button button-small" onClick={() => setShown(true)}>
        Reveal notes
      </button>
    </span>
  );
}

void SpoilerText;

/**
 * Fires the quick rating prompt when this item becomes Completed by a single user action
 * on its page (status menu, completion suggestions). Bulk edits/imports/sync never come through here.
 */
function useCompletionWatcher(id: string) {
  const prev = useRef<string | null>(null);
  const app = useApp();
  useEffect(() => {
    let alive = true;
    void call(getApi().items.get({ id }))
      .then((it) => {
        if (!alive) return;
        if (prev.current && prev.current !== 'completed' && it.personal.status === 'completed')
          emitCompleted(it.id, it.meta.title, it.personal.rating);
        prev.current = it.personal.status;
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id, app.dataVersion]);
}
