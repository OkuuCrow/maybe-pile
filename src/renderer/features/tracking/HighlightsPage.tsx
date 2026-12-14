/**
 * 2.4 §2 — global Highlights view (Full mode): full-text search, filters (type, favourite,
 * date), selection, copy and export to Markdown / plain text. Spoiler-flagged highlights
 * of shielded items stay hidden until revealed and are left out of copies/exports unless
 * "Include spoilers" is ticked.
 */
import { useEffect, useState } from 'react';
import { MEDIA_TYPES, type MediaType } from '../../../shared/enums';
import type { HighlightListItem } from '../../../shared/views-24';
import { call, errorOf, getApi } from '../../app/api';
import { useApp } from '../../app/context';
import { fmtDateTime, typeLabelPlural } from '../../app/strings';
import { useToast } from '../../app/toast';
import { EmptyState, ErrorBox, Loading } from '../../components/Bits';
import { Checkbox, TextField } from '../../components/Fields';
import { locationText } from './ItemPanels24';

const PAGE = 100;

export function HighlightsPage() {
  const app = useApp();
  const toast = useToast();
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  const [types, setTypes] = useState<MediaType[]>([]);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [items, setItems] = useState<HighlightListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ReturnType<typeof errorOf> | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [includeSpoilers, setIncludeSpoilers] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(text), 250);
    return () => clearTimeout(t);
  }, [text]);

  const load = (offset: number) => {
    setLoading(true);
    void call(
      getApi().highlights.search({
        text: debounced,
        types,
        favoritesOnly,
        itemId: null,
        from: /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null,
        to: /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : null,
        offset,
        limit: PAGE,
      }),
    )
      .then((r) => {
        setItems((xs) => (offset === 0 ? r.items : [...xs, ...r.items]));
        setTotal(r.total);
        setError(null);
      })
      .catch((e: unknown) => setError(errorOf(e)))
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    setSelected(new Set());
    load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, types, favoritesOnly, from, to, app.dataVersion]);

  const chosen = selected.size > 0 ? [...selected] : items.map((h) => h.id);
  const copy = async () => {
    try {
      const { text: out } = await call(
        getApi().highlights.copyText({ ids: chosen.slice(0, 5000), format: 'markdown', includeSpoilers }),
      );
      await navigator.clipboard.writeText(out);
      toast.success(`Copied ${chosen.length} highlight${chosen.length === 1 ? '' : 's'} as Markdown.`);
    } catch (e) {
      toast.error(errorOf(e));
    }
  };
  const exportFile = async (format: 'markdown' | 'text') => {
    try {
      const r = await call(
        getApi().highlights.exportFile({ ids: chosen.slice(0, 5000), format, includeSpoilers }),
      );
      if (r) toast.success(`Saved “${r.fileLabel}”.`);
    } catch (e) {
      toast.error(errorOf(e));
    }
  };

  return (
    <div className="page highlights-page">
      <h1>Highlights</h1>
      <div className="toolbar">
        <TextField label="Search highlights and notes" value={text} onChange={setText} type="search" />
        <fieldset className="check-group">
          <legend>Type</legend>
          <div className="row wrap">
            {MEDIA_TYPES.map((t) => (
              <label key={t} className="check-inline">
                <input
                  type="checkbox"
                  checked={types.includes(t)}
                  onChange={(e) =>
                    setTypes((xs) => (e.target.checked ? [...xs, t] : xs.filter((x) => x !== t)))
                  }
                />{' '}
                {typeLabelPlural(t)}
              </label>
            ))}
          </div>
        </fieldset>
        <Checkbox label="Only favourites" checked={favoritesOnly} onChange={setFavoritesOnly} />
        <div className="row wrap">
          <TextField label="Saved from" type="date" value={from} onChange={setFrom} />
          <TextField label="Saved until" type="date" value={to} onChange={setTo} />
        </div>
      </div>
      <div className="row wrap" role="group" aria-label="Copy and export">
        <span className="muted">
          {selected.size > 0 ? `${selected.size} selected` : `All ${items.length} shown`}
        </span>
        <button type="button" className="button" onClick={() => void copy()} disabled={items.length === 0}>
          Copy as Markdown
        </button>
        <button
          type="button"
          className="button"
          onClick={() => void exportFile('markdown')}
          disabled={items.length === 0}
        >
          Export Markdown…
        </button>
        <button
          type="button"
          className="button"
          onClick={() => void exportFile('text')}
          disabled={items.length === 0}
        >
          Export plain text…
        </button>
        <Checkbox label="Include spoilers" checked={includeSpoilers} onChange={setIncludeSpoilers} />
      </div>
      <p className="muted" role="status">
        {loading ? 'Searching…' : `${total} highlight${total === 1 ? '' : 's'}`}
      </p>
      {error && <ErrorBox error={error} onRetry={() => load(0)} />}
      {!loading && items.length === 0 && !error ? (
        <EmptyState art="search" title="No highlights found">
          Add highlights from an item's page (press H there, or use “Add highlight”).
        </EmptyState>
      ) : (
        <ul className="highlight-list">
          {items.map((h) => {
            const hidden = h.spoiler && h.shielded && !revealed.has(h.id);
            const loc = locationText(h.locationKind, h.locationValue);
            return (
              <li key={h.id} className="highlight">
                <label className="check-inline">
                  <input
                    type="checkbox"
                    checked={selected.has(h.id)}
                    onChange={(e) =>
                      setSelected((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(h.id);
                        else n.delete(h.id);
                        return n;
                      })
                    }
                  />
                  <span className="visually-hidden">Select highlight from {h.itemTitle}</span>
                </label>
                <blockquote>
                  {hidden ? (
                    <span className="spoiler-hidden">
                      <span className="muted">Spoiler highlight hidden (Spoiler Shield).</span>{' '}
                      <button
                        type="button"
                        className="button button-small"
                        onClick={() => setRevealed((s) => new Set(s).add(h.id))}
                      >
                        Reveal
                      </button>
                    </span>
                  ) : (
                    <q className="highlight-text">{h.text}</q>
                  )}
                </blockquote>
                <p className="muted highlight-meta">
                  <a href={`#/item/${h.itemId}`}>{h.itemTitle}</a>
                  {loc && <> · {loc}</>}
                  {h.favorite && (
                    <>
                      {' '}
                      · <span aria-hidden="true">★</span> Favourite
                    </>
                  )}
                  {h.spoiler && <> · Spoiler</>} · {fmtDateTime(h.createdAt)}
                </p>
                {h.note && !hidden && <p className="highlight-note">{h.note}</p>}
              </li>
            );
          })}
        </ul>
      )}
      {loading && items.length === 0 && <Loading />}
      {items.length < total && !loading && (
        <button type="button" className="button" onClick={() => load(items.length)}>
          Show more
        </button>
      )}
    </div>
  );
}
