/**
 * 2.4 Home additions: the optional "Random highlight" card (§2, off by default; never
 * shows a spoiler-flagged highlight of a shielded item) and the "Next episode" line on
 * Continue rows (§6).
 */
import { useState } from 'react';
import type { ItemSummary } from '../../../shared/types';
import { relativeLabel } from '../../../domain/airing';
import { isShown } from '../../../shared/feature-registry';
import { call, getApi, useAsync } from '../../app/api';
import { useApp } from '../../app/context';
import { locationText } from './ItemPanels24';

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const newSeed = () => Math.floor(Math.random() * 2 ** 31);

export function RandomHighlightCard() {
  const app = useApp();
  const on =
    (app.settings?.tracking.randomHighlightCard ?? false) && isShown('feature.randomHighlight', app.level);
  const [seed, setSeed] = useState(newSeed);
  const q = useAsync(
    () => (on ? call(getApi().highlights.random({ seed })) : Promise.resolve(null)),
    [on, seed, app.dataVersion],
  );
  if (!on || !q.data) return null;
  const h = q.data;
  const where = locationText(h.locationKind, h.locationValue);
  return (
    <section className="card random-highlight" aria-labelledby="random-highlight-h">
      <h2 id="random-highlight-h">A highlight from your pile</h2>
      <blockquote className="highlight-quote">
        <p>{h.text}</p>
        <footer>
          — <a href={`#/item/${h.itemId}`}>{h.itemTitle}</a>
          {where ? `, ${where}` : ''}
        </footer>
      </blockquote>
      <button type="button" className="button button-small" onClick={() => setSeed(newSeed())}>
        Show another
      </button>
    </section>
  );
}

export function NextAiringLine({ next }: { next: NonNullable<ItemSummary['nextAiring']> }) {
  const app = useApp();
  if (app.level !== 'full') return null;
  return (
    <span className="muted next-airing">
      S{next.season}E{next.episode}: {relativeLabel(next, new Date(), TZ)}
    </span>
  );
}
