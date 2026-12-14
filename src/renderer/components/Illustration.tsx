/**
 * 2.5 original spot illustrations: "the pile" — a loose stack of offset cards with a
 * dog-eared top card, a paper clip and (sometimes) a tiny face. Drawn for Maybe Pile only;
 * every fill comes from theme tokens through CSS classes (styles/look.css), so they follow
 * light/dark/accent/High Contrast. Decorative: aria-hidden, the surrounding text says it all.
 * Settings → Appearance → Illustrations hides them (html[data-illustrations='off']).
 */
import type { ReactNode } from 'react';

export type IllustrationKind =
  'library' | 'upNext' | 'search' | 'caughtUp' | 'pick' | 'backup' | 'error' | 'welcome';

/** The shared stack: three offset cards; the top one has a dog-ear and a clip. */
function Stack({ lean = 0, face = false }: { lean?: number; face?: boolean }) {
  return (
    <g>
      <rect
        className="ill-paper ill-edge"
        x="22"
        y="40"
        width="64"
        height="44"
        rx="3"
        transform="rotate(-7 54 62)"
      />
      <rect
        className="ill-paper ill-edge"
        x="26"
        y="34"
        width="64"
        height="44"
        rx="3"
        transform="rotate(4 58 56)"
      />
      <g transform={`rotate(${lean} 56 52)`}>
        <path
          className="ill-paper ill-edge"
          d="M24 28h54l10 10v38a3 3 0 0 1-3 3H27a3 3 0 0 1-3-3V31a3 3 0 0 1 3-3z"
        />
        <path className="ill-fold ill-edge" d="M78 28v7a3 3 0 0 0 3 3h7" />
        <rect className="ill-accent" x="24" y="28" width="4" height="51" rx="1.5" />
        <path className="ill-clip" d="M40 22v14a4 4 0 0 0 8 0V24a2.5 2.5 0 0 0-5 0v11" fill="none" />
        {face ? (
          <g className="ill-ink">
            <circle cx="49" cy="55" r="2.2" />
            <circle cx="63" cy="55" r="2.2" />
            <path d="M50 63q6 5 12 0" fill="none" className="ill-stroke" />
          </g>
        ) : (
          <g className="ill-lines">
            <rect x="36" y="48" width="38" height="3.5" rx="1.75" />
            <rect x="36" y="57" width="28" height="3.5" rx="1.75" />
            <rect x="36" y="66" width="33" height="3.5" rx="1.75" />
          </g>
        )}
      </g>
    </g>
  );
}

const EXTRAS: Record<IllustrationKind, ReactNode> = {
  library: <circle className="ill-mark" cx="96" cy="26" r="5" />,
  upNext: (
    <g>
      <path className="ill-mark" d="M92 18l12 10-12 10z" />
      <circle className="ill-mark ill-soft" cx="18" cy="24" r="3" />
    </g>
  ),
  search: (
    <g>
      <circle className="ill-glass ill-stroke-accent" cx="94" cy="70" r="11" />
      <path className="ill-stroke-accent" d="M102 78l9 9" fill="none" />
    </g>
  ),
  caughtUp: (
    <g>
      <circle className="ill-mark" cx="96" cy="26" r="11" />
      <path className="ill-check" d="M90.5 26.5l4 4 7-8" fill="none" />
    </g>
  ),
  pick: (
    <g>
      <path className="ill-mark" d="M98 12l2.4 6.2L107 20l-6.6 1.8L98 28l-2.4-6.2L89 20l6.6-1.8z" />
      <path className="ill-mark ill-soft" d="M14 30l1.5 3.5L19 35l-3.5 1.5L14 40l-1.5-3.5L9 35l3.5-1.5z" />
    </g>
  ),
  backup: (
    <g>
      <rect className="ill-paper ill-edge" x="86" y="58" width="24" height="22" rx="3" />
      <path className="ill-check" d="M92 69l4 4 8-9" fill="none" />
    </g>
  ),
  error: (
    <g>
      <circle className="ill-warn" cx="96" cy="26" r="10" />
      <rect className="ill-on-warn" x="94.6" y="19" width="2.8" height="9" rx="1.4" />
      <circle className="ill-on-warn" cx="96" cy="32" r="1.6" />
    </g>
  ),
  welcome: (
    <g>
      <path className="ill-mark" d="M94 14l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" />
      <circle className="ill-mark ill-soft" cx="104" cy="34" r="3" />
    </g>
  ),
};

export function Illustration({ kind, className = '' }: { kind: IllustrationKind; className?: string }) {
  const face = kind === 'library' || kind === 'welcome' || kind === 'caughtUp' || kind === 'pick';
  const lean = kind === 'error' ? 9 : kind === 'pick' ? -4 : 0;
  return (
    <svg
      className={`illustration illustration-${kind} ${className}`}
      viewBox="0 0 120 96"
      width="120"
      height="96"
      aria-hidden="true"
      focusable="false"
      data-illustration={kind}
    >
      <ellipse className="ill-shadow" cx="58" cy="88" rx="40" ry="4" />
      <Stack lean={lean} face={face} />
      {EXTRAS[kind]}
    </svg>
  );
}
