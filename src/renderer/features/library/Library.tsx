import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  MEDIA_TYPES,
  SORT_FIELDS,
  STATUSES,
  type MediaType,
  type SortField,
  type Status,
} from '../../../shared/enums';
import { DEFAULT_LIBRARY_QUERY, LibraryQuerySchema, type LibraryQuery } from '../../../shared/schemas';
import type { ItemSummary, TagCount } from '../../../shared/types';
import type { AspectView, ExperienceOptionView } from '../../../shared/views-24';
import { DEFAULT_LAYOUTS } from '../../../domain/layouts';
import { ratingToStars } from '../../../domain/rating';
import { call, errorOf, getApi, useAsync } from '../../app/api';
import { useApp } from '../../app/context';
import { AddToListDialog } from '../lists/ListsPage';
import { SnoozeDialog } from '../health/HealthPage';
import { S, fmtPartialDate, statusLabel, typeLabel, typeLabelPlural } from '../../app/strings';
import { useToast } from '../../app/toast';
import { isTypingTarget } from '../../app/shortcuts';
import { ariaKeys, eventMatches, useBindings } from '../../app/keymap';
import { gapCountLabel } from '../../../domain/gaps';
import { relativeLabel } from '../../../domain/airing';

const LOCAL_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
import {
  Cover,
  EmptyState,
  ErrorBox,
  Highlight,
  ProgressBar,
  RATING_OPTIONS,
  RatingDisplay,
  Skeleton,
  StatusBadge,
  TypeBadge,
} from '../../components/Bits';
import { ConfirmDialog, Dialog } from '../../components/Dialog';
import { ListInput, TextField } from '../../components/Fields';
import { suggestTags } from '../tracking/tagSuggest';
import { QuickActions } from '../simple/QuickActions';
import { BulkEditDialog } from './BulkEditDialog';
import { SharePageDialog } from './SharePageDialog';
import { IconClose, IconGrid, IconList, IconSearch, IconStar } from '../../components/Icons';
import { ratingForKey } from '../../../domain/polish';
import { ratingLabel } from '../../../domain/rating';
import type { DropReasonView } from '../../../shared/ipc-contract-23';
import { FavoriteToggle, toggleFavorites } from '../polish/item';
import { QuickLook } from '../polish/QuickLook';
import { RecentSearches, recordSearch } from '../polish/recent';

const PAGE = 200;
const SORT_LABELS: Record<SortField, string> = {
  title: 'Title',
  dateAdded: 'Date added',
  updatedAt: 'Last updated',
  rating: 'Rating',
  aspect: 'Aspect rating',
  status: 'Status',
  releaseDate: 'Release date',
  progress: 'Progress',
  favorite: 'Favorites first',
};

function readHint(): Partial<LibraryQuery> | null {
  try {
    const raw = sessionStorage.getItem('mp-library-hint');
    sessionStorage.removeItem('mp-library-hint');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    // A saved view passes its whole (validated) query.
    const full = LibraryQuerySchema.safeParse(parsed);
    if (full.success) return { ...full.data, offset: 0, limit: PAGE };
    const h = parsed as {
      statuses?: unknown;
      types?: unknown;
      tags?: unknown;
      upNextOnly?: unknown;
      listId?: unknown;
      health?: unknown;
      favoritesOnly?: unknown;
      waiting?: unknown;
      hasGaps?: unknown;
    };
    const out: Partial<LibraryQuery> = {};
    if (h.hasGaps === true) out.hasGaps = true;
    if (h.upNextOnly === true) out.upNextOnly = true;
    if (h.favoritesOnly === true) out.favoritesOnly = true;
    if (h.waiting === 'any' || h.waiting === 'new') out.waiting = h.waiting;
    if (typeof h.listId === 'string' && /^[0-9a-f-]{36}$/i.test(h.listId)) out.listId = h.listId;
    if (h.health === 'stale' || h.health === 'snoozed') out.health = h.health;
    if (Array.isArray(h.types))
      out.types = h.types.filter((t): t is MediaType => (MEDIA_TYPES as readonly unknown[]).includes(t));
    if (Array.isArray(h.statuses))
      out.statuses = h.statuses.filter((t): t is Status => (STATUSES as readonly unknown[]).includes(t));
    if (Array.isArray(h.tags))
      out.tags = h.tags.filter((t): t is string => typeof t === 'string').slice(0, 10);
    return out;
  } catch {
    return null;
  }
}

export function Library() {
  const app = useApp();
  const toast = useToast();
  const [query, setQuery] = useState<LibraryQuery>(() => {
    const hint = readHint();
    const base = app.settings?.libraryQuery ?? DEFAULT_LIBRARY_QUERY;
    return hint
      ? { ...DEFAULT_LIBRARY_QUERY, sort: base.sort, direction: base.direction, ...hint }
      : { ...base, offset: 0, limit: PAGE };
  });
  const [textDraft, setTextDraft] = useState(query.text);
  const [items, setItems] = useState<ItemSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ReturnType<typeof errorOf> | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const view = app.settings?.libraryView ?? 'grid';
  const layout = app.layouts?.library ?? DEFAULT_LAYOUTS.library;
  const tags = useAsync(() => call(getApi().items.tags()), [app.dataVersion]);
  const lists = useAsync(() => call(getApi().lists.list()), [app.dataVersion]);
  const seq = useRef(0);

  // Debounced search text → query.
  useEffect(() => {
    const t = setTimeout(() => setQuery((q) => (q.text === textDraft ? q : { ...q, text: textDraft })), 200);
    return () => clearTimeout(t);
  }, [textDraft]);

  // Persist filters/sort per user (debounced).
  const { updateSettings } = app;
  useEffect(() => {
    const t = setTimeout(() => {
      void updateSettings({ libraryQuery: { ...query, offset: 0, limit: PAGE } }).catch(() => undefined);
    }, 600);
    return () => clearTimeout(t);
  }, [query, updateSettings]);

  const load = useCallback(
    async (offset: number) => {
      const mine = ++seq.current;
      setLoading(true);
      try {
        const page = await call(getApi().items.query({ ...query, offset, limit: PAGE }));
        if (mine !== seq.current) return;
        setTotal(page.total);
        setItems((prev) => (offset === 0 ? page.items : [...prev, ...page.items]));
        setError(null);
      } catch (e) {
        if (mine === seq.current) setError(errorOf(e));
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    },
    [query],
  );

  useEffect(() => {
    void load(0);
  }, [load, app.dataVersion]);

  // Drop selections that are no longer in the result set.
  useEffect(() => {
    setSelected((s) => {
      const ids = new Set(items.map((i) => i.id));
      const next = new Set([...s].filter((id) => ids.has(id)));
      return next.size === s.size ? s : next;
    });
  }, [items]);

  const patch = (p: Partial<LibraryQuery>) => setQuery((q) => ({ ...q, ...p, offset: 0 }));
  const reset = () => {
    setTextDraft('');
    setQuery({ ...DEFAULT_LIBRARY_QUERY, sort: query.sort, direction: query.direction });
  };
  const activeFilterCount =
    query.types.length +
    query.statuses.length +
    query.tags.length +
    (query.ratingMin !== null ? 1 : 0) +
    (query.ratingMax !== null ? 1 : 0) +
    (query.addedFrom ? 1 : 0) +
    (query.addedTo ? 1 : 0) +
    (query.listId ? 1 : 0) +
    (query.upNextOnly ? 1 : 0) +
    (query.health ? 1 : 0) +
    (query.favoritesOnly ? 1 : 0) +
    (query.waiting ? 1 : 0) +
    (query.dropReasonId ? 1 : 0) +
    (query.aspectId ? 1 : 0) +
    (query.platformId ? 1 : 0) +
    (query.formatId ? 1 : 0) +
    (query.seenInCinema ? 1 : 0) +
    (query.hasGaps ? 1 : 0) +
    (query.text ? 1 : 0);
  const tracking = useAsync(
    async (): Promise<TrackingFilterData> =>
      app.level === 'full'
        ? {
            aspects: await call(getApi().aspects.list({ type: null, includeArchived: false })),
            options: await call(getApi().experience.options({ type: null, includeArchived: false })),
          }
        : { aspects: [], options: [] },
    [app.dataVersion, app.level],
  );
  const dropReasons = useAsync(
    () =>
      app.level === 'full' ? call(getApi().drops.reasons({ includeArchived: true })) : Promise.resolve([]),
    [app.dataVersion, app.level],
  );

  const toggleSelect = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const blocks: Record<string, ReactNode> = {
    search: (
      <div className="toolbar-block search-block" key="search">
        <label htmlFor="library-search" className="visually-hidden">
          {S.library.search}
        </label>
        <span className="search-icon" aria-hidden="true">
          <IconSearch />
        </span>
        <input
          id="library-search"
          className="input search-input"
          type="search"
          value={textDraft}
          placeholder={S.library.searchPlaceholder}
          onChange={(e) => setTextDraft(e.target.value)}
          onKeyDown={(e) =>
            e.key === 'Enter' && recordSearch(textDraft, app.settings?.polish.recentSearches ?? true)
          }
          onBlur={() => recordSearch(textDraft, app.settings?.polish.recentSearches ?? true)}
          aria-describedby="library-count"
        />
        {!textDraft && <RecentSearches onPick={setTextDraft} />}
      </div>
    ),
    filters: (
      <FilterBar
        key="filters"
        lists={lists.data ?? []}
        query={query}
        patch={patch}
        tags={tags.data ?? []}
        dropReasons={dropReasons.data ?? []}
        tracking={tracking.data ?? EMPTY_TRACKING}
      />
    ),
    sort: (
      <div className="toolbar-block row" key="sort">
        <label htmlFor="sort-field">{S.library.sort}</label>
        <select
          id="sort-field"
          className="input input-inline"
          value={query.sort}
          onChange={(e) => patch({ sort: e.target.value as SortField })}
        >
          {SORT_FIELDS.map((f) => (
            <option key={f} value={f}>
              {SORT_LABELS[f]}
            </option>
          ))}
        </select>
        <label htmlFor="sort-dir" className="visually-hidden">
          {S.library.direction}
        </label>
        <select
          id="sort-dir"
          className="input input-inline"
          value={query.direction}
          onChange={(e) => patch({ direction: e.target.value as 'asc' | 'desc' })}
        >
          <option value="asc">{S.library.asc}</option>
          <option value="desc">{S.library.desc}</option>
        </select>
      </div>
    ),
    viewToggle: (
      <div className="toolbar-block segmented" role="group" aria-label={S.library.view} key="view">
        <button
          type="button"
          className="button"
          aria-pressed={view === 'grid'}
          onClick={() => void app.updateSettings({ libraryView: 'grid' })}
        >
          <IconGrid /> {S.library.grid}
        </button>
        <button
          type="button"
          className="button"
          aria-pressed={view === 'list'}
          onClick={() => void app.updateSettings({ libraryView: 'list' })}
        >
          <IconList /> {S.library.list}
        </button>
      </div>
    ),
    statusStrip: <StatusStrip key="strip" query={query} patch={patch} />,
    bulkBar: (
      <BulkBar
        key="bulk"
        selected={selected}
        allIds={items.map((i) => i.id)}
        setSelected={setSelected}
        onDone={() => app.bumpData()}
        readOnly={app.info?.readOnly ?? false}
        toast={toast}
      />
    ),
  };

  const simple = app.level === 'simple';
  return (
    <div className="page library-page">
      <div className="page-header">
        <h1>{S.library.title}</h1>
        <p id="library-count" className="muted" aria-live="polite">
          {loading && items.length === 0 ? S.common.loading : S.library.results(total)}
        </p>
      </div>
      {simple ? (
        <SimpleToolbar query={query} patch={patch} search={blocks['search']} bulkBar={blocks['bulkBar']} />
      ) : (
        <>
          <div className="library-toolbar">{layout.filter((c) => c.visible).map((c) => blocks[c.id])}</div>
          <FullExtras
            query={query}
            setQuery={(q) => (setTextDraft(q.text), setQuery({ ...q, offset: 0, limit: PAGE }))}
            selected={selected}
          />
        </>
      )}
      {!simple && activeFilterCount > 0 && (
        <ActiveChips
          lists={lists.data ?? []}
          dropReasons={dropReasons.data ?? []}
          tracking={tracking.data ?? EMPTY_TRACKING}
          query={query}
          patch={patch}
          clearText={() => setTextDraft('')}
          reset={reset}
        />
      )}
      {error && <ErrorBox error={error} onRetry={() => void load(0)} />}
      {!error &&
        !loading &&
        total === 0 &&
        (activeFilterCount > 0 ? (
          <EmptyState
            art="search"
            title={S.library.noMatches}
            action={
              <button type="button" className="button" onClick={reset}>
                {S.library.clearFilters}
              </button>
            }
          />
        ) : (
          <EmptyState
            art="library"
            title={S.library.emptyTitle}
            action={
              <button type="button" className="button button-primary" onClick={() => app.openAdd()}>
                {S.nav.add}
              </button>
            }
          >
            {S.library.emptyBody}
          </EmptyState>
        ))}
      {loading && items.length === 0 && <Skeleton rows={6} label="Loading your pile…" />}
      {items.length > 0 && (
        <Results
          items={items}
          total={total}
          view={view}
          query={query.text}
          selected={selected}
          toggleSelect={toggleSelect}
          onNeedMore={() => {
            if (!loading && items.length < total) void load(items.length);
          }}
          open={(id) => app.navigate({ name: 'item', id })}
          onChanged={() => app.bumpData()}
        />
      )}
      {items.length > 0 && items.length < total && (
        <div className="center">
          <button type="button" className="button" onClick={() => void load(items.length)} disabled={loading}>
            {loading ? S.common.loading : `${S.library.loadMore} (${items.length} of ${total})`}
          </button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ filters */

function CheckGroup<T extends string>({
  legend,
  options,
  values,
  onChange,
  label,
}: {
  legend: string;
  options: readonly T[];
  values: T[];
  onChange: (v: T[]) => void;
  label: (v: T) => string;
}) {
  const id = useId();
  return (
    <fieldset className="check-group">
      <legend>{legend}</legend>
      {options.map((o) => (
        <span key={o} className="check-inline">
          <input
            id={`${id}-${o}`}
            type="checkbox"
            checked={values.includes(o)}
            onChange={(e) => onChange(e.target.checked ? [...values, o] : values.filter((v) => v !== o))}
          />
          <label htmlFor={`${id}-${o}`}>{label(o)}</label>
        </span>
      ))}
    </fieldset>
  );
}

interface TrackingFilterData {
  aspects: AspectView[];
  options: ExperienceOptionView[];
}
const EMPTY_TRACKING: TrackingFilterData = { aspects: [], options: [] };

function FilterBar({
  lists,
  query,
  patch,
  tags,
  dropReasons,
  tracking,
}: {
  lists: { id: string; name: string }[];
  query: LibraryQuery;
  patch: (p: Partial<LibraryQuery>) => void;
  tags: TagCount[];
  dropReasons: DropReasonView[];
  tracking: TrackingFilterData;
}) {
  const app = useApp();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="toolbar-block filter-block">
      <button
        type="button"
        className="button"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => setOpen((o) => !o)}
      >
        Filters{query.types.length + query.statuses.length + query.tags.length > 0 ? ` (active)` : ''}
      </button>
      <div id={`${id}-panel`} className="filter-panel card" hidden={!open}>
        <CheckGroup
          legend="Type"
          options={MEDIA_TYPES}
          values={query.types}
          onChange={(v) => patch({ types: v })}
          label={typeLabelPlural}
        />
        <CheckGroup
          legend="Status"
          options={STATUSES}
          values={query.statuses}
          onChange={(v) => patch({ statuses: v })}
          label={statusLabel}
        />
        <fieldset className="check-group">
          <legend>Tags</legend>
          {tags.length > 60 && (
            <ListInput
              label="Find a tag"
              values={query.tags}
              onChange={(v) => patch({ tags: v.slice(0, 10) })}
              max={10}
              suggest={async (draft, exclude) => (await suggestTags(draft, exclude)).filter((x) => !x.create)}
            />
          )}
          {tags.length === 0 ? (
            <p className="muted">No tags yet.</p>
          ) : (
            <>
              <div className="row">
                <label htmlFor={`${id}-tagmode`}>Match</label>
                <select
                  id={`${id}-tagmode`}
                  className="input input-inline"
                  value={query.tagMode}
                  onChange={(e) => patch({ tagMode: e.target.value as 'any' | 'all' })}
                >
                  <option value="any">any selected tag</option>
                  <option value="all">all selected tags</option>
                </select>
              </div>
              <div className="tag-checks">
                {tags.slice(0, 60).map((t) => (
                  <span key={t.tag} className="check-inline">
                    <input
                      id={`${id}-tag-${t.tag}`}
                      type="checkbox"
                      checked={query.tags.some((x) => x.toLowerCase() === t.tag.toLowerCase())}
                      onChange={(e) =>
                        patch({
                          tags: e.target.checked
                            ? [...query.tags, t.tag]
                            : query.tags.filter((x) => x.toLowerCase() !== t.tag.toLowerCase()),
                        })
                      }
                    />
                    <label htmlFor={`${id}-tag-${t.tag}`}>
                      {t.tag} ({t.count})
                    </label>
                  </span>
                ))}
              </div>
            </>
          )}
        </fieldset>
        <fieldset className="check-group">
          <legend>Rating</legend>
          <div className="row">
            <label htmlFor={`${id}-rmin`}>From</label>
            <select
              id={`${id}-rmin`}
              className="input input-inline"
              value={query.ratingMin ?? ''}
              onChange={(e) => patch({ ratingMin: e.target.value ? Number(e.target.value) : null })}
            >
              {RATING_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.value === '' ? 'Any' : o.label}
                </option>
              ))}
            </select>
            <label htmlFor={`${id}-rmax`}>to</label>
            <select
              id={`${id}-rmax`}
              className="input input-inline"
              value={query.ratingMax ?? ''}
              onChange={(e) => patch({ ratingMax: e.target.value ? Number(e.target.value) : null })}
            >
              {RATING_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.value === '' ? 'Any' : o.label}
                </option>
              ))}
            </select>
          </div>
        </fieldset>
        <fieldset className="check-group">
          <legend>Date added</legend>
          <div className="row">
            <label htmlFor={`${id}-from`}>From</label>
            <input
              id={`${id}-from`}
              type="date"
              className="input input-inline"
              value={query.addedFrom ?? ''}
              onChange={(e) => patch({ addedFrom: e.target.value || null })}
            />
            <label htmlFor={`${id}-to`}>to</label>
            <input
              id={`${id}-to`}
              type="date"
              className="input input-inline"
              value={query.addedTo ?? ''}
              onChange={(e) => patch({ addedTo: e.target.value || null })}
            />
          </div>
        </fieldset>
        <fieldset className="check-group">
          <legend>Collections</legend>
          <div className="row wrap">
            <label htmlFor={`${id}-list`}>List</label>
            <select
              id={`${id}-list`}
              className="input input-inline"
              value={query.listId ?? ''}
              onChange={(e) => patch({ listId: e.target.value || null })}
            >
              <option value="">Any</option>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            <label className="check-inline">
              <input
                type="checkbox"
                checked={query.upNextOnly}
                onChange={(e) => patch({ upNextOnly: e.target.checked })}
              />{' '}
              Only Up Next
            </label>
            <label htmlFor={`${id}-health`}>Pile Health</label>
            <select
              id={`${id}-health`}
              className="input input-inline"
              value={query.health ?? ''}
              onChange={(e) => patch({ health: (e.target.value || null) as LibraryQuery['health'] })}
            >
              <option value="">Any</option>
              <option value="stale">Stale (needs a look)</option>
              <option value="snoozed">Snoozed</option>
            </select>
          </div>
        </fieldset>
        <fieldset className="check-group">
          <legend>Marks</legend>
          <div className="row wrap">
            <label className="check-inline">
              <input
                type="checkbox"
                checked={query.favoritesOnly}
                onChange={(e) => patch({ favoritesOnly: e.target.checked })}
              />{' '}
              Only favorites
            </label>
            <label htmlFor={`${id}-waiting`}>Waiting for more</label>
            <select
              id={`${id}-waiting`}
              className="input input-inline"
              value={query.waiting ?? ''}
              onChange={(e) => patch({ waiting: (e.target.value || null) as LibraryQuery['waiting'] })}
            >
              <option value="">Any</option>
              <option value="any">Flagged as waiting</option>
              <option value="new">New content available</option>
            </select>
            {dropReasons.length > 0 && (
              <>
                <label htmlFor={`${id}-drop`}>Drop reason</label>
                <select
                  id={`${id}-drop`}
                  className="input input-inline"
                  value={query.dropReasonId ?? ''}
                  onChange={(e) => patch({ dropReasonId: e.target.value || null })}
                >
                  <option value="">Any</option>
                  {dropReasons.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                      {r.archived ? ' (archived)' : ''}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
        </fieldset>
        {app.level === 'full' && (
          <fieldset className="check-group">
            <legend>Tracking</legend>
            <div className="row wrap">
              {tracking.aspects.length > 0 && (
                <>
                  <label htmlFor={`${id}-aspect`}>Aspect</label>
                  <select
                    id={`${id}-aspect`}
                    className="input input-inline"
                    value={query.aspectId ?? ''}
                    onChange={(e) =>
                      patch({
                        aspectId: e.target.value || null,
                        aspectMin: e.target.value ? query.aspectMin : null,
                      })
                    }
                  >
                    <option value="">Any</option>
                    {tracking.aspects.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({typeLabel(a.type)})
                      </option>
                    ))}
                  </select>
                  <label htmlFor={`${id}-aspectmin`}>at least</label>
                  <select
                    id={`${id}-aspectmin`}
                    className="input input-inline"
                    value={query.aspectMin ?? ''}
                    disabled={!query.aspectId}
                    onChange={(e) => patch({ aspectMin: e.target.value ? Number(e.target.value) : null })}
                  >
                    {RATING_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.value === '' ? 'Any value' : o.label}
                      </option>
                    ))}
                  </select>
                </>
              )}
              {(['platform', 'format'] as const).map((kind) => {
                const opts = tracking.options.filter((o) => o.kind === kind);
                if (opts.length === 0) return null;
                const key = kind === 'platform' ? 'platformId' : 'formatId';
                return (
                  <span key={kind} className="row">
                    <label htmlFor={`${id}-${kind}`}>
                      {kind === 'platform' ? 'Platform / service' : 'Format'}
                    </label>
                    <select
                      id={`${id}-${kind}`}
                      className="input input-inline"
                      value={query[key] ?? ''}
                      onChange={(e) => patch({ [key]: e.target.value || null })}
                    >
                      <option value="">Any</option>
                      {opts.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} ({typeLabel(o.type)})
                        </option>
                      ))}
                    </select>
                  </span>
                );
              })}
              <label className="check-inline">
                <input
                  type="checkbox"
                  checked={query.seenInCinema}
                  onChange={(e) => patch({ seenInCinema: e.target.checked })}
                />{' '}
                Seen in cinema
              </label>
              <label className="check-inline">
                <input
                  type="checkbox"
                  checked={query.hasGaps}
                  onChange={(e) => patch({ hasGaps: e.target.checked })}
                />{' '}
                Has gaps
              </label>
            </div>
          </fieldset>
        )}
      </div>
    </div>
  );
}

function ActiveChips({
  lists,
  dropReasons,
  tracking,
  query,
  patch,
  clearText,
  reset,
}: {
  lists: { id: string; name: string }[];
  dropReasons: DropReasonView[];
  tracking: TrackingFilterData;
  query: LibraryQuery;
  patch: (p: Partial<LibraryQuery>) => void;
  clearText: () => void;
  reset: () => void;
}) {
  const chips: { key: string; label: string; remove: () => void }[] = [];
  if (query.text)
    chips.push({
      key: 'text',
      label: `Search: “${query.text}”`,
      remove: () => (clearText(), patch({ text: '' })),
    });
  for (const t of query.types)
    chips.push({
      key: `t${t}`,
      label: `Type: ${typeLabel(t)}`,
      remove: () => patch({ types: query.types.filter((x) => x !== t) }),
    });
  for (const s of query.statuses)
    chips.push({
      key: `s${s}`,
      label: `Status: ${statusLabel(s)}`,
      remove: () => patch({ statuses: query.statuses.filter((x) => x !== s) }),
    });
  for (const t of query.tags)
    chips.push({
      key: `g${t}`,
      label: `Tag: ${t}${query.tags.length > 1 ? ` (${query.tagMode})` : ''}`,
      remove: () => patch({ tags: query.tags.filter((x) => x !== t) }),
    });
  if (query.ratingMin !== null)
    chips.push({
      key: 'rmin',
      label: `Rating ≥ ${ratingToStars(query.ratingMin)}★`,
      remove: () => patch({ ratingMin: null }),
    });
  if (query.ratingMax !== null)
    chips.push({
      key: 'rmax',
      label: `Rating ≤ ${ratingToStars(query.ratingMax)}★`,
      remove: () => patch({ ratingMax: null }),
    });
  if (query.addedFrom)
    chips.push({
      key: 'af',
      label: `Added from ${fmtPartialDate(query.addedFrom)}`,
      remove: () => patch({ addedFrom: null }),
    });
  if (query.addedTo)
    chips.push({
      key: 'at',
      label: `Added until ${fmtPartialDate(query.addedTo)}`,
      remove: () => patch({ addedTo: null }),
    });
  if (query.listId)
    chips.push({
      key: 'list',
      label: `List: ${lists.find((l) => l.id === query.listId)?.name ?? '…'}`,
      remove: () => patch({ listId: null }),
    });
  if (query.upNextOnly)
    chips.push({ key: 'up', label: 'Only Up Next', remove: () => patch({ upNextOnly: false }) });
  if (query.health)
    chips.push({
      key: 'health',
      label: query.health === 'stale' ? 'Stale (Pile Health)' : 'Snoozed',
      remove: () => patch({ health: null }),
    });
  if (query.favoritesOnly)
    chips.push({ key: 'fav', label: 'Only favorites', remove: () => patch({ favoritesOnly: false }) });
  if (query.waiting)
    chips.push({
      key: 'wait',
      label: query.waiting === 'new' ? 'New content available' : 'Waiting for more',
      remove: () => patch({ waiting: null }),
    });
  if (query.dropReasonId)
    chips.push({
      key: 'drop',
      label: `Dropped because: ${dropReasons.find((r) => r.id === query.dropReasonId)?.label ?? '…'}`,
      remove: () => patch({ dropReasonId: null }),
    });
  if (query.aspectId) {
    const a = tracking.aspects.find((x) => x.id === query.aspectId);
    chips.push({
      key: 'aspect',
      label: `${a?.name ?? 'Aspect'}${query.aspectMin !== null ? ` ≥ ${ratingToStars(query.aspectMin)}★` : ' rated'}`,
      remove: () => patch({ aspectId: null, aspectMin: null }),
    });
  }
  if (query.platformId)
    chips.push({
      key: 'platform',
      label: `Platform: ${tracking.options.find((o) => o.id === query.platformId)?.name ?? '…'}`,
      remove: () => patch({ platformId: null }),
    });
  if (query.formatId)
    chips.push({
      key: 'format',
      label: `Format: ${tracking.options.find((o) => o.id === query.formatId)?.name ?? '…'}`,
      remove: () => patch({ formatId: null }),
    });
  if (query.seenInCinema)
    chips.push({ key: 'cinema', label: 'Seen in cinema', remove: () => patch({ seenInCinema: false }) });
  if (query.hasGaps) chips.push({ key: 'gaps', label: 'Has gaps', remove: () => patch({ hasGaps: false }) });
  return (
    <div className="active-filters">
      <ul className="chip-list" aria-label="Active filters">
        {chips.map((c) => (
          <li key={c.key} className="chip">
            <span>{c.label}</span>
            <button
              type="button"
              className="chip-remove"
              aria-label={`Remove filter ${c.label}`}
              onClick={c.remove}
            >
              <IconClose size={12} />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="button button-small" onClick={reset}>
        {S.library.clearFilters}
      </button>
    </div>
  );
}

function StatusStrip({ query, patch }: { query: LibraryQuery; patch: (p: Partial<LibraryQuery>) => void }) {
  const app = useApp();
  const d = useAsync(() => call(getApi().items.dashboard()), [app.dataVersion]);
  return (
    <div className="toolbar-block status-strip" role="group" aria-label="Quick status filter">
      {STATUSES.map((s: Status) => {
        const on = query.statuses.length === 1 && query.statuses[0] === s;
        return (
          <button
            key={s}
            type="button"
            className="button button-small"
            aria-pressed={on}
            onClick={() => patch({ statuses: on ? [] : [s] })}
          >
            <StatusBadge status={s} /> <span>{d.data?.countsByStatus[s] ?? '…'}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ bulk */

function BulkBar({
  selected,
  allIds,
  setSelected,
  onDone,
  readOnly,
  toast,
}: {
  selected: Set<string>;
  allIds: string[];
  setSelected: (s: Set<string>) => void;
  onDone: () => void;
  readOnly: boolean;
  toast: ReturnType<typeof useToast>;
}) {
  const [status, setStatus] = useState<Status>('in_progress');
  const [tag, setTag] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const id = useId();
  const ids = [...selected];
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(msg);
      onDone();
    } catch (e) {
      toast.error(errorOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="toolbar-block bulk-bar" role="group" aria-label="Bulk actions">
      <span aria-live="polite">{S.library.selected(selected.size)}</span>
      <button
        type="button"
        className="button button-small"
        onClick={() => setSelected(new Set(allIds))}
        disabled={allIds.length === 0}
      >
        Select all shown
      </button>
      <button
        type="button"
        className="button button-small"
        onClick={() => setSelected(new Set())}
        disabled={selected.size === 0}
      >
        Clear selection
      </button>
      {selected.size > 0 && !readOnly && (
        <>
          <button
            type="button"
            className="button button-small"
            disabled={busy}
            onClick={() => void toggleFavorites(ids, true, toast, onDone)}
          >
            <IconStar size={14} /> Favorite
          </button>
          <button
            type="button"
            className="button button-small"
            disabled={busy}
            onClick={() => void toggleFavorites(ids, false, toast, onDone)}
          >
            Unfavorite
          </button>
          <label htmlFor={`${id}-status`} className="visually-hidden">
            New status
          </label>
          <select
            id={`${id}-status`}
            className="input input-inline"
            value={status}
            onChange={(e) => setStatus(e.target.value as Status)}
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="button button-small"
            disabled={busy}
            onClick={() =>
              void run(
                () => call(getApi().items.bulk({ action: 'setStatus', ids, status })),
                `Set ${ids.length} item(s) to ${statusLabel(status)}.`,
              )
            }
          >
            Set status
          </button>
          <label htmlFor={`${id}-tag`} className="visually-hidden">
            Tag
          </label>
          <input
            id={`${id}-tag`}
            className="input input-inline"
            placeholder="Tag"
            value={tag}
            onChange={(e) => setTag(e.target.value)}
          />
          <button
            type="button"
            className="button button-small"
            disabled={busy || !tag.trim()}
            onClick={() =>
              void run(
                () => call(getApi().items.bulk({ action: 'addTag', ids, tag })),
                `Added tag to ${ids.length} item(s).`,
              )
            }
          >
            Add tag
          </button>
          <button
            type="button"
            className="button button-small"
            disabled={busy || !tag.trim()}
            onClick={() =>
              void run(
                () => call(getApi().items.bulk({ action: 'removeTag', ids, tag })),
                `Removed tag from ${ids.length} item(s).`,
              )
            }
          >
            Remove tag
          </button>
          <button
            type="button"
            className="button button-small"
            disabled={busy}
            onClick={() =>
              void run(
                () => call(getApi().items.bulk({ action: 'addUpNext', ids })),
                'Added to Up Next (completed and dropped items are skipped).',
              )
            }
          >
            Add to Up Next
          </button>
          <button
            type="button"
            className="button button-small"
            disabled={busy || ids.length > 500}
            title={ids.length > 500 ? 'Select up to 500 items' : undefined}
            onClick={() => {
              setBusy(true);
              void call(getApi().artwork.bulkAutoPick({ itemIds: ids, slots: null }))
                .then((r) => {
                  toast.success(
                    `Artwork: ${r.updated} updated, ${r.keptUserChoice} kept your choice, ${r.noCandidates} had nothing new${r.failed ? `, ${r.failed} failed` : ''}.`,
                  );
                  onDone();
                })
                .catch((e: unknown) => toast.error(errorOf(e)))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? 'Working…' : 'Auto-pick artwork'}
          </button>
          <button
            type="button"
            className="button button-small"
            disabled={busy}
            onClick={() => setListOpen(true)}
          >
            Add to list…
          </button>
          <button
            type="button"
            className="button button-small"
            disabled={busy}
            onClick={() => setSnoozeOpen(true)}
          >
            Snooze…
          </button>
          <button
            type="button"
            className="button button-small button-danger"
            disabled={busy}
            onClick={() => setConfirm(true)}
          >
            Delete…
          </button>
        </>
      )}
      {listOpen && <AddToListDialog itemIds={ids} onClose={() => setListOpen(false)} onDone={onDone} />}
      {snoozeOpen && (
        <SnoozeDialog
          count={ids.length}
          title={null}
          onCancel={() => setSnoozeOpen(false)}
          onSnooze={(until) => {
            setSnoozeOpen(false);
            void run(
              () => call(getApi().items.bulk({ action: 'snooze', ids, until })),
              `Snoozed ${ids.length} item(s) until ${fmtPartialDate(until)}.`,
            );
          }}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title={`Delete ${ids.length} item(s)?`}
          message={
            <p>
              This removes the selected items together with their progress history, notes and cached artwork.
              You can undo for a few seconds afterwards.
            </p>
          }
          confirmLabel={`Delete ${ids.length} item(s)`}
          destructive
          typeToConfirm={ids.length > 1 ? 'DELETE' : undefined}
          busy={busy}
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false);
            void (async () => {
              try {
                const r = await call(getApi().items.remove({ ids }));
                setSelected(new Set());
                onDone();
                toast.show({
                  kind: 'success',
                  message: `Deleted ${r.count} item(s).`,
                  action: {
                    label: 'Undo',
                    run: () =>
                      void call(getApi().items.undoRemove({ ids })).then(onDone, (e: unknown) =>
                        toast.error(errorOf(e)),
                      ),
                  },
                });
              } catch (e) {
                toast.error(errorOf(e));
              }
            })();
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ results (virtualized) */

/**
 * Row/column metrics per density (2.3). They mirror styles/tokens.css (--row-h, --cover-min)
 * and scale with the effective root font size, so Compact + large text never clips.
 */
const METRICS = {
  compact: { listRow: 28, gridMinCol: 104, gridText: 136, baseFont: 12.5 },
  normal: { listRow: 36, gridMinCol: 156, gridText: 132, baseFont: 14 },
  spacious: { listRow: 52, gridMinCol: 180, gridText: 168, baseFont: 15 },
} as const;
const OVERSCAN = 4;

function useSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 1000, height: 700 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width || 1000, height: entry.contentRect.height || 700 });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** Effective root font size ÷ the density's nominal size (text size, theme font scale, OS scaling). */
function useFontFactor(deps: unknown[]): number {
  const [f, setF] = useState(1);
  useLayoutEffect(() => {
    const px = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 14;
    const d = (document.documentElement.dataset['density'] ?? 'normal') as keyof typeof METRICS;
    setF(Math.max(1, px / (METRICS[d] ?? METRICS.normal).baseFont));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return f;
}

function Results({
  items,
  total,
  view,
  query,
  selected,
  toggleSelect,
  onNeedMore,
  open,
  onChanged,
}: {
  items: ItemSummary[];
  total: number;
  view: 'grid' | 'list';
  query: string;
  selected: Set<string>;
  toggleSelect: (id: string) => void;
  onNeedMore: () => void;
  open: (id: string) => void;
  onChanged: () => void;
}) {
  const app = useApp();
  const toast = useToast();
  const scrollRef = useRef<HTMLDivElement>(null);
  const size = useSize(scrollRef);
  const density = app.settings?.interface.density ?? 'normal';
  const factor = useFontFactor([density, app.settings?.interface.textSize, app.theme]);
  const m = METRICS[density];
  const [scrollTop, setScrollTop] = useState(0);
  const [peek, setPeek] = useState<number | null>(null);
  const cols =
    view === 'grid' ? Math.max(1, Math.floor(size.width / (m.gridMinCol * Math.min(factor, 1.5)))) : 1;
  const colW = size.width / cols;
  // Grid rows: 2:3 cover from the real column width + the text block; list rows: one line.
  // The cover is the column minus ~14 px of cell padding, borders and link padding; 12 errs tall.
  const rowH =
    view === 'grid'
      ? Math.round(Math.max(60, colW - 12) * 1.5 + m.gridText * factor)
      : Math.round(m.listRow * factor);
  const rows = Math.ceil(items.length / cols);
  const firstRow = Math.max(0, Math.floor(scrollTop / rowH) - OVERSCAN);
  const lastRow = Math.min(rows - 1, Math.ceil((scrollTop + size.height) / rowH) + OVERSCAN);
  const start = firstRow * cols;
  const end = Math.min(items.length, (lastRow + 1) * cols);
  const visible = useMemo(() => items.slice(start, end), [items, start, end]);
  const pendingFocus = useRef<number | null>(null);
  const full = app.level === 'full';
  const numberKeys = app.settings?.polish.numberKeyRating ?? true;
  const bindings = useBindings();

  useEffect(() => {
    if (lastRow >= rows - 2) onNeedMore();
  }, [lastRow, rows, onNeedMore]);

  useEffect(() => {
    if (pendingFocus.current === null) return;
    const el = scrollRef.current?.querySelector<HTMLElement>(
      `[data-index="${pendingFocus.current}"] .item-link`,
    );
    if (el) {
      el.focus();
      pendingFocus.current = null;
    }
  });

  const moveTo = (idx: number) => {
    const target = Math.max(0, Math.min(items.length - 1, idx));
    const row = Math.floor(target / cols);
    const sc = scrollRef.current;
    if (sc) {
      if (row * rowH < sc.scrollTop) sc.scrollTop = row * rowH;
      else if ((row + 1) * rowH > sc.scrollTop + sc.clientHeight)
        sc.scrollTop = (row + 1) * rowH - sc.clientHeight;
      setScrollTop(sc.scrollTop);
    }
    pendingFocus.current = target;
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-index="${target}"] .item-link`);
    if (el) {
      el.focus();
      pendingFocus.current = null;
    }
  };

  /** §3.4: number keys rate the focused item, with an announced result and Undo. */
  const rate = async (item: ItemSummary, rating: number | null) => {
    if (item.rating === rating) return;
    const prev = item.rating;
    try {
      await call(getApi().items.setRating({ id: item.id, rating }));
      onChanged();
      toast.success(
        rating === null ? `Rating cleared for ${item.title}.` : `${item.title}: ${ratingLabel(rating)}.`,
        {
          label: 'Undo',
          run: () => void call(getApi().items.setRating({ id: item.id, rating: prev })).then(onChanged),
        },
      );
    } catch (e) {
      toast.error(errorOf(e));
    }
  };

  const onKeyDown = (e: ReactKeyboardEvent, index: number, item: ItemSummary) => {
    if (isTypingTarget(e.target) && (e.target as HTMLElement).tagName !== 'INPUT') return;
    const onLink = (e.target as HTMLElement).classList.contains('item-link');
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        moveTo(index + cols);
        return;
      case 'ArrowUp':
        e.preventDefault();
        moveTo(index - cols);
        return;
      case 'ArrowRight':
        if (view === 'grid') {
          e.preventDefault();
          moveTo(index + 1);
        }
        return;
      case 'ArrowLeft':
        if (view === 'grid') {
          e.preventDefault();
          moveTo(index - 1);
        }
        return;
      case 'Home':
        e.preventDefault();
        moveTo(0);
        return;
      case 'End':
        e.preventDefault();
        moveTo(items.length - 1);
        return;
    }
    // 2.4 §8: select / quick look / favorite follow Settings → Keyboard (defaults X, Space, F).
    if (!onLink || e.repeat) return;
    if (eventMatches(bindings, 'library.quickLook', e)) {
      e.preventDefault();
      // §3.3 Quick look (Full mode); Simple Mode keeps it as select.
      if (full) setPeek(index);
      else toggleSelect(item.id);
      return;
    }
    if (eventMatches(bindings, 'library.select', e)) {
      e.preventDefault();
      toggleSelect(item.id);
      return;
    }
    if (eventMatches(bindings, 'library.favorite', e) && !app.info?.readOnly) {
      e.preventDefault();
      void toggleFavorites([item.id], !item.favorite, toast, onChanged);
      return;
    }
    if (onLink && numberKeys && !e.ctrlKey && !e.metaKey && !e.altKey && !app.info?.readOnly) {
      const r = ratingForKey(e.code, e.shiftKey);
      if (r) {
        e.preventDefault();
        void rate(item, r.rating);
      }
    }
  };

  return (
    <div
      className={`results results-${view}`}
      ref={scrollRef}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
    >
      <ul
        className="results-inner"
        style={{ height: rows * rowH }}
        aria-label={`Library items, ${total} total`}
      >
        {visible.map((it, i) => {
          const index = start + i;
          const row = Math.floor(index / cols);
          const col = index % cols;
          const style =
            view === 'grid'
              ? { top: row * rowH, left: `${(col / cols) * 100}%`, width: `${100 / cols}%`, height: rowH }
              : { top: row * rowH, left: 0, right: 0, height: rowH };
          return (
            <li
              key={it.id}
              className={`result ${selected.has(it.id) ? 'result-selected' : ''}`}
              style={style}
              data-index={index}
              aria-setsize={total}
              aria-posinset={index + 1}
            >
              <ItemCard
                item={it}
                view={view}
                query={query}
                selected={selected.has(it.id)}
                onToggle={() => toggleSelect(it.id)}
                onKeyDown={(e) => onKeyDown(e, index, it)}
                open={open}
                onChanged={onChanged}
              />
            </li>
          );
        })}
      </ul>
      {peek !== null && items[peek] && (
        <QuickLook
          item={items[peek]}
          position={peek + 1}
          total={total}
          onMove={(d) => {
            const n = Math.max(0, Math.min(items.length - 1, peek + d));
            setPeek(n);
            moveTo(n);
          }}
          onOpen={() => {
            const it = items[peek];
            setPeek(null);
            if (it) open(it.id);
          }}
          onClose={() => {
            const idx = peek;
            setPeek(null);
            moveTo(idx);
          }}
        />
      )}
    </div>
  );
}

function ItemCard({
  item,
  view,
  query,
  selected,
  onToggle,
  onKeyDown,
  open,
  onChanged,
}: {
  item: ItemSummary;
  view: 'grid' | 'list';
  query: string;
  selected: boolean;
  onToggle: () => void;
  onKeyDown: (e: ReactKeyboardEvent) => void;
  open: (id: string) => void;
  onChanged: () => void;
}) {
  const cbId = useId();
  const app = useApp();
  const fav = !!item.favorite;
  const bindings = useBindings();
  const cardKeys = ['library.quickLook', 'library.favorite']
    .map((c) => ariaKeys(bindings, c))
    .filter(Boolean)
    .concat('0 1 2 3 4 5')
    .join(' ');
  const badges = (
    <>
      {item.newContent && <span className="badge badge-new">New content</span>}
      {item.waitingForDetails && <span className="badge">Waiting for details</span>}
      {!!item.gapCount && (
        <span className="badge badge-gaps">
          <span aria-hidden="true">◌ </span>
          {gapCountLabel(item.gapCount)}
        </span>
      )}
      {item.resume && (
        <span className="badge badge-resume">
          <span aria-hidden="true">⏸ </span>
          {item.resume.summary}
        </span>
      )}
      {item.nextAiring && app.level === 'full' && (
        <span className="badge badge-airing">
          Next episode: {relativeLabel(item.nextAiring, new Date(), LOCAL_TZ).replace(/^Airs/, 'airs')}
        </span>
      )}
    </>
  );
  if (view === 'list')
    return (
      <div className="item-card item-card-list" title={item.title} data-type={item.type}>
        <input
          id={cbId}
          type="checkbox"
          className="item-select"
          checked={selected}
          onChange={onToggle}
          onKeyDown={onKeyDown}
          aria-label={`Select ${item.title}`}
        />
        <a
          className="item-link"
          href={`#/item/${item.id}`}
          onKeyDown={onKeyDown}
          aria-keyshortcuts={cardKeys}
          onClick={(e) => {
            e.preventDefault();
            open(item.id);
          }}
        >
          <Cover url={item.thumbUrl} title={item.title} type={item.type} size="thumb" />
          <span className="cell cell-title">
            <span className="item-title">
              <Highlight text={item.title} query={query} />
            </span>
            {item.year !== null && <span className="muted cell-year"> {item.year}</span>}
            {badges}
          </span>
          <span className="cell cell-type">
            <TypeBadge type={item.type} />
          </span>
          <span className="cell cell-status">
            <StatusBadge status={item.status} />
          </span>
          <span className="cell cell-progress muted">{item.progressLabel}</span>
          <span className="cell cell-rating">
            <RatingDisplay rating={item.rating} />
          </span>
          <span className="cell cell-updated muted">
            <span className="visually-hidden">Updated </span>
            {fmtPartialDate(item.updatedAt.slice(0, 10))}
          </span>
        </a>
        <span className="cell-actions">
          {fav || app.level === 'full' ? (
            <FavoriteToggle itemId={item.id} title={item.title} favorite={fav} onChange={onChanged} compact />
          ) : null}
          <QuickActions item={item} compact />
        </span>
      </div>
    );
  return (
    <div className={`item-card item-card-${view}`} data-type={item.type}>
      <input
        id={cbId}
        type="checkbox"
        className="item-select"
        checked={selected}
        onChange={onToggle}
        onKeyDown={onKeyDown}
        aria-label={`Select ${item.title}`}
      />
      <span className="item-fav">
        <FavoriteToggle itemId={item.id} title={item.title} favorite={fav} onChange={onChanged} compact />
      </span>
      <a
        className="item-link"
        href={`#/item/${item.id}`}
        onKeyDown={onKeyDown}
        title={item.title}
        onClick={(e) => {
          e.preventDefault();
          open(item.id);
        }}
      >
        <Cover url={item.thumbUrl} title={item.title} type={item.type} size="medium" />
        <span className="item-text">
          <span className="item-title">
            <Highlight text={item.title} query={query} />
          </span>
          <span className="item-meta">
            <TypeBadge type={item.type} />
            {item.year !== null && <span>{item.year}</span>}
          </span>
          <span className="item-meta">
            <StatusBadge status={item.status} />
            <RatingDisplay rating={item.rating} />
          </span>
          <ProgressBar percent={item.progressPercent} label={item.progressLabel} />
          {item.nextStep && !item.nextStepSpoiler && (
            <span className="next-step-line">Next: {item.nextStep}</span>
          )}
          {item.checklist && <ChecklistMeter done={item.checklist.done} total={item.checklist.total} />}
          {badges}
        </span>
      </a>
      <QuickActions item={item} compact />
    </div>
  );
}

function ChecklistMeter({ done, total }: { done: number; total: number }) {
  const app = useApp();
  if (app.level !== 'full') return null;
  return (
    <span className="checklist-meter">
      Checklist {done} of {total}
      <span className="meter" aria-hidden="true">
        <span style={{ width: `${Math.round((done / Math.max(1, total)) * 100)}%` }} />
      </span>
    </span>
  );
}

const SIMPLE_SORTS: { value: string; label: string; sort: SortField; direction: 'asc' | 'desc' }[] = [
  { value: 'updated', label: 'Recently updated', sort: 'updatedAt', direction: 'desc' },
  { value: 'title', label: 'Title', sort: 'title', direction: 'asc' },
  { value: 'rating', label: 'Rating', sort: 'rating', direction: 'desc' },
  { value: 'added', label: 'Date added', sort: 'dateAdded', direction: 'desc' },
];

/** Simple Mode: one search box, type tabs (tracked types), one status filter, four sorts. */
function SimpleToolbar({
  query,
  patch,
  search,
  bulkBar,
}: {
  query: LibraryQuery;
  patch: (p: Partial<LibraryQuery>) => void;
  search: ReactNode;
  bulkBar: ReactNode;
}) {
  const app = useApp();
  const counts = useAsync(() => call(getApi().items.dashboard()), [app.dataVersion]);
  const hidden = new Set(app.settings?.interface.hiddenTypes ?? []);
  // Hidden types that still contain items stay visible (hiding never hides data).
  const types = MEDIA_TYPES.filter((t) => !hidden.has(t) || (counts.data?.countsByType[t] ?? 0) > 0);
  const current = query.types.length === 1 ? query.types[0] : null;
  const sortValue =
    SIMPLE_SORTS.find((x) => x.sort === query.sort && x.direction === query.direction)?.value ?? 'updated';
  return (
    <div className="library-toolbar simple-toolbar">
      {search}
      <div role="tablist" aria-label="Type" className="tabs type-tabs">
        {[null, ...types].map((t) => (
          <button
            key={t ?? 'all'}
            type="button"
            role="tab"
            aria-selected={current === t || (t === null && query.types.length === 0)}
            className="tab"
            onClick={() => patch({ types: t ? [t] : [] })}
          >
            {t ? typeLabelPlural(t) : 'All'}
          </button>
        ))}
      </div>
      <div className="toolbar-block row">
        <label htmlFor="simple-status">Status</label>
        <select
          id="simple-status"
          className="input input-inline"
          value={query.statuses.length === 1 ? query.statuses[0] : ''}
          onChange={(e) => patch({ statuses: e.target.value ? [e.target.value as Status] : [] })}
        >
          <option value="">Any status</option>
          {STATUSES.map((st) => (
            <option key={st} value={st}>
              {statusLabel(st)}
            </option>
          ))}
        </select>
        <label htmlFor="simple-sort">Sort</label>
        <select
          id="simple-sort"
          className="input input-inline"
          value={sortValue}
          onChange={(e) => {
            const o = SIMPLE_SORTS.find((x) => x.value === e.target.value);
            if (o) patch({ sort: o.sort, direction: o.direction });
          }}
        >
          {SIMPLE_SORTS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      {bulkBar}
    </div>
  );
}

/** Full mode: saved views, save current view, bulk edit and share page for the selection. */
function FullExtras({
  query,
  setQuery,
  selected,
}: {
  query: LibraryQuery;
  setQuery: (q: LibraryQuery) => void;
  selected: Set<string>;
}) {
  const app = useApp();
  const toast = useToast();
  const views = useAsync(() => call(getApi().views.list()), [app.dataVersion]);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [bulk, setBulk] = useState(false);
  const [share, setShare] = useState(false);
  return (
    <div className="library-extras row-wrap">
      {(views.data ?? []).length > 0 && (
        <div className="toolbar-block row">
          <label htmlFor="views-select">Views</label>
          <select
            id="views-select"
            className="input input-inline"
            value=""
            onChange={(e) => {
              const v = (views.data ?? []).find((x) => x.id === e.target.value);
              if (v) {
                setQuery(v.query);
                if (v.notices.length) toast.show({ kind: 'info', message: v.notices.join(' ') });
              }
            }}
          >
            <option value="">Choose a view…</option>
            {(views.data ?? []).map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <button type="button" className="button button-small" onClick={() => setSaving(true)}>
        Save view…
      </button>
      <a className="button button-small" href="#/wall">
        Cover wall
      </a>
      <a className="button button-small" href="#/triage">
        Triage
      </a>
      <a className="button button-small" href="#/trash">
        Recently deleted
      </a>
      {selected.size > 0 && (
        <>
          <button type="button" className="button button-small" onClick={() => setBulk(true)}>
            Edit {selected.size} selected…
          </button>
          <button type="button" className="button button-small" onClick={() => setShare(true)}>
            Share page…
          </button>
        </>
      )}
      {saving && (
        <Dialog
          title="Save this view"
          onClose={() => setSaving(false)}
          size="small"
          footer={
            <button
              type="button"
              className="button button-primary"
              disabled={!name.trim()}
              onClick={() =>
                void call(
                  getApi().views.save({
                    id: null,
                    name,
                    query: { ...query, offset: 0, limit: 200 },
                    viewMode: app.settings?.libraryView ?? 'grid',
                    pinned: false,
                  }),
                )
                  .then(() => {
                    toast.success(`Saved view “${name}”.`);
                    setSaving(false);
                    setName('');
                    views.reload();
                  })
                  .catch((e: unknown) => toast.error(errorOf(e)))
              }
            >
              Save
            </button>
          }
        >
          <TextField
            label="Name"
            value={name}
            onChange={setName}
            maxLength={80}
            hint="Saves the current search, filters, sort and view."
          />
        </Dialog>
      )}
      {bulk && <BulkEditDialog ids={[...selected]} onClose={() => setBulk(false)} />}
      {share && (
        <SharePageDialog source={{ kind: 'items', ids: [...selected] }} onClose={() => setShare(false)} />
      )}
    </div>
  );
}
