/**
 * 2.5 motion utility: resolves the Motion setting centrally (domain/look.ts resolveMotion)
 * and mirrors it on <html> so CSS can honor it everywhere:
 *   data-motion="full|reduced|off"   durations/distances (styles/tokens.css)
 *   data-decorative="true|false"     staggered entrances, wiggles, shimmer
 *   data-celebrate="true|false"      paper confetti, Pick for Me shuffle
 *   data-illustrations="on|off"      spot illustrations
 *   data-texture="on|off"            paper grain
 *   data-contrast="high|normal"      High Contrast theme or OS "more contrast"
 *   data-hidden="true|false"         window hidden/minimized -> every animation paused
 * Components that animate from JS (confetti, Pick for Me) read useMotion() instead of
 * guessing, so the same rules apply to CSS and script.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { durationMs, resolveMotion, type DurationToken, type ResolvedMotion } from '../../domain/look';
import { useApp } from './context';

function mediaStore(query: string) {
  return {
    subscribe(cb: () => void) {
      const mq = typeof window.matchMedia === 'function' ? window.matchMedia(query) : null;
      mq?.addEventListener('change', cb);
      return () => mq?.removeEventListener('change', cb);
    },
    get(): boolean {
      return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
    },
  };
}
const reducedStore = mediaStore('(prefers-reduced-motion: reduce)');
const contrastStore = mediaStore('(prefers-contrast: more)');

export function useMediaQuery(store: ReturnType<typeof mediaStore>): boolean {
  return useSyncExternalStore(store.subscribe, store.get, () => false);
}

export interface MotionState extends ResolvedMotion {
  highContrast: boolean;
  /** Resolved duration for a token in ms (0 when Off). */
  ms: (t: DurationToken) => number;
}

/** The resolved motion state for this window. */
export function useMotion(): MotionState {
  const app = useApp();
  const osReduced = useMediaQuery(reducedStore);
  const osContrast = useMediaQuery(contrastStore);
  const look = app.settings?.look;
  const ui = app.settings?.interface;
  const highContrast = Boolean(app.theme?.highContrast) || osContrast;
  const m = resolveMotion({
    pref: look?.motion ?? 'system',
    osReduced,
    reduceEffects: ui?.reduceEffects ?? false,
    highContrast,
    density: ui?.density ?? 'normal',
    celebrations: look?.celebrations ?? true,
  });
  return { ...m, highContrast, ms: (t) => durationMs(t, m) };
}

/** Applies the motion/decoration attributes on <html>; mounted once by the shell. */
export function useLookAttributes(): void {
  const app = useApp();
  const m = useMotion();
  const look = app.settings?.look;
  const reduceEffects = app.settings?.interface.reduceEffects ?? false;
  useEffect(() => {
    const d = document.documentElement.dataset;
    d['motion'] = m.level;
    d['decorative'] = String(m.decorative);
    d['celebrate'] = String(m.celebrate);
    d['contrast'] = m.highContrast ? 'high' : 'normal';
    d['illustrations'] = look?.illustrations === false ? 'off' : 'on';
    d['texture'] = look?.paperTexture && !m.highContrast && !reduceEffects ? 'on' : 'off';
  }, [m.level, m.decorative, m.celebrate, m.highContrast, look, reduceEffects]);
  // Idle CPU ≈ 0: pause every running animation while the window is hidden/minimized.
  useEffect(() => {
    const onVis = () => {
      document.documentElement.dataset['hidden'] = String(document.visibilityState === 'hidden');
    };
    onVis();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
}
