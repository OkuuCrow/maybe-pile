/**
 * 2.5 "done" flourish: when something is marked Completed, a checkmark draws itself and a
 * few paper-confetti pieces in token colors pop once (≤ 900 ms). Only with Full motion and
 * Celebrations on; never loops; decorative (aria-hidden) — the completion is already
 * announced by the toast/live region, so nobody waits for the animation.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { confettiPieces, DURATIONS } from '../../../domain/look';
import { useMotion } from '../../app/motion';
import { COMPLETED_EVENT } from '../simple/QuickActions';

export function CelebrationHost() {
  const motion = useMotion();
  const [burst, setBurst] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const celebrate = motion.celebrate;
  useEffect(() => {
    if (!celebrate) return;
    const on = () => {
      if (document.visibilityState === 'hidden') return;
      setBurst((b) => b + 1);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setBurst(0), DURATIONS.celebrate + 100);
    };
    window.addEventListener(COMPLETED_EVENT, on);
    return () => {
      window.removeEventListener(COMPLETED_EVENT, on);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [celebrate]);
  const pieces = useMemo(() => confettiPieces(10, burst || 7), [burst]);
  if (!celebrate || burst === 0) return null;
  return (
    <div className="celebration" aria-hidden="true" key={burst} data-testid="celebration">
      <svg className="celebration-check" viewBox="0 0 48 48" width="48" height="48">
        <circle cx="24" cy="24" r="22" className="celebration-disc" />
        <path d="M14 25l7 7 13-15" className="celebration-tick" fill="none" />
      </svg>
      {pieces.map((p, i) => (
        <span
          key={i}
          className={`confetti confetti-${p.tone}`}
          style={
            {
              '--dx': `${p.dx}px`,
              '--dy': `${p.dy}px`,
              '--rot': `${p.rot}deg`,
              '--delay': `${p.delay}ms`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
