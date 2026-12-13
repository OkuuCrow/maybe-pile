/**
 * 2.5 Home greeting + Quick add (Simple and Full Home). No new data: the line under the
 * greeting uses the dashboard counts; Quick add is the existing omnibox (library search +
 * "Add …" + paste a link); the type chips open the Library filtered to that type.
 * Settings → Appearance → Greeting turns the greeting off (on by default in both modes).
 */
import { useEffect, useState } from 'react';
import type { MediaType } from '../../../shared/enums';
import type { DashboardData } from '../../../shared/types';
import { dayPart, GREETINGS, pileSummaryLine } from '../../../domain/look';
import { useApp } from '../../app/context';
import { TypeIcon } from '../../components/Icons';
import { Omnibox } from '../simple/Omnibox';

const CHIP_ORDER: readonly MediaType[] = ['movie', 'tv', 'anime', 'game', 'book'];
const CHIP_LABELS: Record<MediaType, string> = {
  movie: 'Movie',
  tv: 'Show',
  anime: 'Anime',
  game: 'Game',
  book: 'Book',
};

/** Re-renders at most once a minute so the greeting follows the time of day. */
function useHour(): number {
  const [h, setH] = useState(() => new Date().getHours());
  useEffect(() => {
    const t = setInterval(() => setH(new Date().getHours()), 60_000);
    return () => clearInterval(t);
  }, []);
  return h;
}

export function HomeGreeting({ data }: { data: DashboardData | null }) {
  const app = useApp();
  const hour = useHour();
  if (app.settings?.look.greeting === false) return null;
  const line = data
    ? pileSummaryLine({
        inProgress: data.countsByStatus.in_progress,
        planned: data.countsByStatus.planned,
      })
    : '';
  return (
    <div className="home-greeting">
      <p className="greeting-title">{GREETINGS[dayPart(hour)]}</p>
      {line && <p className="greeting-line">{line}</p>}
    </div>
  );
}

export function QuickAddBar({ id = 'home-omnibox' }: { id?: string }) {
  const app = useApp();
  const hidden = new Set(app.settings?.interface.hiddenTypes ?? []);
  const openType = (t: MediaType) => {
    try {
      sessionStorage.setItem('mp-library-hint', JSON.stringify({ types: [t] }));
    } catch {
      /* ignore */
    }
    app.navigate({ name: 'library' });
  };
  return (
    <section className="quick-add" aria-label="Quick add">
      <Omnibox id={id} />
      <div className="quick-add-foot">
        <span className="quick-add-chips" role="group" aria-label="Show in Library">
          {CHIP_ORDER.filter((t) => !hidden.has(t)).map((t) => (
            <button
              key={t}
              type="button"
              className="chip chip-choice type-chip"
              data-type={t}
              onClick={() => openType(t)}
            >
              <TypeIcon type={t} />
              {CHIP_LABELS[t]}
            </button>
          ))}
        </span>
        <span className="quick-add-hint muted">
          <kbd>Enter</kbd> opens or adds
        </span>
      </div>
    </section>
  );
}
