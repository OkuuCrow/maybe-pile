/**
 * 2.5 Settings → Appearance: Accent and Motion (top, both modes) and the decorative
 * switches — Celebrations, Illustrations, Paper texture, Greeting (under "More").
 * Values save on change and apply instantly (theme reload for Accent; <html> data
 * attributes for the rest, see app/motion.ts).
 */
import { useId } from 'react';
import { ACCENT_LABELS, ACCENT_PALETTES, ACCENTS, MOTION_PREFS, type MotionPref } from '../../../domain/look';
import { ACCENTABLE_THEME_IDS } from '../../../domain/themes';
import type { LookSettings } from '../../../shared/schemas';
import { errorOf } from '../../app/api';
import { useApp } from '../../app/context';
import { useMotion } from '../../app/motion';
import { useToast } from '../../app/toast';
import { Toggle } from '../notifications/shared';

const MOTION_LABELS: Record<MotionPref, { label: string; hint: string }> = {
  system: { label: 'Match my computer', hint: 'Follows the system “reduce motion” setting.' },
  full: { label: 'Full', hint: 'Small, quick animations.' },
  reduced: { label: 'Reduced', hint: 'Short fades only, no movement.' },
  off: { label: 'Off', hint: 'Changes happen instantly.' },
};

function useLook() {
  const app = useApp();
  const toast = useToast();
  const look = app.settings?.look;
  const set = async (p: Partial<LookSettings>, reloadTheme = false) => {
    if (!look) return;
    try {
      await app.updateSettings({ look: { ...look, ...p } });
      if (reloadTheme) app.reloadTheme();
    } catch (e) {
      toast.error(errorOf(e));
    }
  };
  return { app, look, set };
}

export function LookControls() {
  const { app, look, set } = useLook();
  const motion = useMotion();
  const name = useId();
  if (!look) return null;
  const themeId = app.settings?.activeThemeId ?? 'system';
  const accentApplies = ACCENTABLE_THEME_IDS.has(themeId);
  const scheme = app.theme?.light.colorScheme === 'dark' && !app.theme.followSystem ? 'dark' : 'light';
  return (
    <section className="subsection look-controls" aria-labelledby={`${name}-h`}>
      <h3 id={`${name}-h`}>Accent and motion</h3>
      <fieldset className="segmented accent-picker">
        <legend>Accent</legend>
        {ACCENTS.map((a) => (
          <label key={a} className="radio-pill accent-option">
            <input
              type="radio"
              name={`${name}-accent`}
              checked={look.accent === a}
              onChange={() => void set({ accent: a }, true)}
            />
            <span className="accent-swatch" data-accent={a} data-scheme={scheme} aria-hidden="true">
              <span style={{ background: ACCENT_PALETTES[a][scheme].accent }} />
            </span>
            <span>{ACCENT_LABELS[a]}</span>
          </label>
        ))}
      </fieldset>
      {!accentApplies && (
        <p className="field-hint">
          The accent applies to Pile Light, Pile Dark and System. Your current theme keeps its own colors.
        </p>
      )}
      <fieldset className="segmented appearance-choice">
        <legend>Motion</legend>
        {MOTION_PREFS.map((m) => (
          <label key={m} className="radio-pill">
            <input
              type="radio"
              name={`${name}-motion`}
              checked={look.motion === m}
              onChange={() => void set({ motion: m })}
            />
            <span>
              {MOTION_LABELS[m].label}
              <span className="muted"> · {MOTION_LABELS[m].hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="field-hint" role="status">
        Now: {motion.level === 'full' ? 'Full' : motion.level === 'reduced' ? 'Reduced' : 'Off'} motion
        {motion.highContrast && motion.level !== 'off' ? ' (High Contrast keeps decorative motion off)' : ''}.
      </p>
    </section>
  );
}

export function LookMore() {
  const { look, set } = useLook();
  if (!look) return null;
  return (
    <section className="subsection" aria-labelledby="look-more-h">
      <h3 id="look-more-h">Personality</h3>
      <Toggle
        label="Celebrations (a small “done” flourish and the Pick for Me shuffle; Full motion only)"
        checked={look.celebrations}
        onChange={(v) => void set({ celebrations: v })}
      />
      <Toggle
        label="Illustrations (little pile drawings in empty screens)"
        checked={look.illustrations}
        onChange={(v) => void set({ illustrations: v })}
      />
      <Toggle
        label="Paper texture (faint grain on the background; off in High Contrast and Reduce effects)"
        checked={look.paperTexture}
        onChange={(v) => void set({ paperTexture: v })}
      />
      <Toggle
        label="Greeting on Home"
        checked={look.greeting}
        onChange={(v) => void set({ greeting: v })}
      />
    </section>
  );
}
