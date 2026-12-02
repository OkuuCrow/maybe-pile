/**
 * §3.11 Recent searches: the last 10 searches from the omnibox / library search.
 * Stored ONLY in this window's localStorage (never in the library database), so they are
 * excluded from JSON exports, CSV and full backups by construction. Off switch in Settings.
 */
import { useEffect, useState } from 'react';
import { pushRecentSearch, RECENT_SEARCH_CAP } from '../../../domain/polish';
import { useApp } from '../../app/context';

const KEY = 'mp-recent-searches';
const EVENT = 'mp:recent-searches';

export function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(v)
      ? v.filter((x): x is string => typeof x === 'string').slice(0, RECENT_SEARCH_CAP)
      : [];
  } catch {
    return [];
  }
}

export function recordSearch(q: string, enabled: boolean): void {
  if (!enabled || q.trim().length < 2) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(pushRecentSearch(readRecent(), q)));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* storage full / unavailable: nothing to remember */
  }
}

export function clearRecent(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useRecentSearches(): string[] {
  const [list, setList] = useState(readRecent);
  useEffect(() => {
    const h = () => setList(readRecent());
    window.addEventListener(EVENT, h);
    return () => window.removeEventListener(EVENT, h);
  }, []);
  return list;
}

/** Keyboard-selectable list (plain buttons, reachable with Tab) plus Clear. */
export function RecentSearches({ onPick }: { onPick: (q: string) => void }) {
  const app = useApp();
  const list = useRecentSearches();
  if (!(app.settings?.polish.recentSearches ?? true) || list.length === 0) return null;
  return (
    <div className="recent-searches" role="group" aria-label="Recent searches">
      <span className="muted">Recent:</span>
      {list.map((q) => (
        <button key={q} type="button" className="button button-tiny" onClick={() => onPick(q)}>
          {q}
        </button>
      ))}
      <button type="button" className="button button-tiny" onClick={clearRecent}>
        Clear
      </button>
    </div>
  );
}
