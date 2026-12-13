/** 2.5 theme switch cross-fade (kept separate from motion.ts to avoid an import cycle with context). */
/**
 * Runs a DOM change (theme switch) as a quick cross-fade when motion allows and the
 * browser supports view transitions; otherwise applies it instantly.
 */
export function crossFade(apply: () => void): void {
  const level = document.documentElement.dataset['motion'];
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if ((level === 'full' || level === 'reduced') && typeof doc.startViewTransition === 'function') {
    try {
      doc.startViewTransition(apply);
      return;
    } catch {
      /* fall through: apply instantly */
    }
  }
  apply();
}
