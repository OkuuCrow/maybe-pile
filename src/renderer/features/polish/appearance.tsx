/**
 * 2.3 Appearance: Density (Compact / Normal / Spacious) with a live preview strip,
 * Corner style (Square / Slight / Round), Reset appearance, and the one-time
 * "flatter look" note for upgraders. All values apply instantly (data attributes
 * on <html>, see ShellExtras.useAppearanceAttributes) and persist in settings.
 */
import { useId, useState } from 'react';
import { CORNER_STYLES, DENSITIES, type CornerStyle, type Density } from '../../../domain/themes';
import type { InterfaceSettings } from '../../../shared/schemas';
import { errorOf } from '../../app/api';
import { useApp } from '../../app/context';
import { useToast } from '../../app/toast';
import { ConfirmDialog } from '../../components/Dialog';
import { Notice, StatusBadge } from '../../components/Bits';
import { IconStar } from '../../components/Icons';

const DENSITY_LABELS: Record<Density, { label: string; hint: string }> = {
  compact: { label: 'Compact', hint: 'More on screen: single-line rows, smaller covers.' },
  normal: { label: 'Normal', hint: 'Balanced (default).' },
  spacious: { label: 'Spacious', hint: 'Larger click targets and more space.' },
};
const CORNER_LABELS: Record<CornerStyle, { label: string; hint: string }> = {
  square: { label: 'Square', hint: 'Sharp corners.' },
  slight: { label: 'Slight', hint: 'Barely rounded (default).' },
  round: { label: 'Round', hint: 'The softer look from before 2.3.' },
};

export const APPEARANCE_DEFAULTS: Pick<
  InterfaceSettings,
  'textSize' | 'density' | 'cornerStyle' | 'font' | 'lineSpacing' | 'letterSpacing' | 'reduceEffects'
> = {
  textSize: 'normal',
  density: 'normal',
  cornerStyle: 'slight',
  font: 'default',
  lineSpacing: 'normal',
  letterSpacing: 'normal',
  reduceEffects: false,
};

function RadioCards<T extends string>({
  legend,
  value,
  options,
  labels,
  onChange,
}: {
  legend: string;
  value: T;
  options: readonly T[];
  labels: Record<T, { label: string; hint: string }>;
  onChange: (v: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="segmented appearance-choice">
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o} className="radio-pill">
          <input type="radio" name={name} checked={value === o} onChange={() => onChange(o)} />
          <span>
            {labels[o].label}
            <span className="muted"> · {labels[o].hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** A miniature of real components; it follows the live density/corner attributes on <html>. */
function PreviewStrip() {
  return (
    <div className="preview-strip" aria-label="Preview of the current density and corner style" role="group">
      <button type="button" className="button button-primary" tabIndex={-1} aria-hidden="true">
        Button
      </button>
      <input className="input input-inline" aria-hidden="true" tabIndex={-1} readOnly value="Input" />
      <span className="badge">Badge</span>
      <span className="chip">Tag</span>
      <StatusBadge status="in_progress" />
      <span className="preview-row">
        <span className="preview-thumb" aria-hidden="true" />
        <span className="preview-title">A list row with a long title that truncates…</span>
        <IconStar size={14} filled />
      </span>
    </div>
  );
}

export function AppearanceControls() {
  const app = useApp();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const s = app.settings;
  if (!s) return null;
  const ui = s.interface;
  const setUi = (p: Partial<InterfaceSettings>) =>
    void app.updateSettings({ interface: { ...ui, ...p } }).catch((e: unknown) => toast.error(errorOf(e)));
  return (
    <section className="subsection" aria-labelledby="ap-shape">
      <h3 id="ap-shape">Density and corners</h3>
      <RadioCards
        legend="Density"
        value={ui.density}
        options={DENSITIES}
        labels={DENSITY_LABELS}
        onChange={(v) => setUi({ density: v })}
      />
      <RadioCards
        legend="Corner style"
        value={ui.cornerStyle}
        options={CORNER_STYLES}
        labels={CORNER_LABELS}
        onChange={(v) => setUi({ cornerStyle: v, appearanceNoteDismissed: true })}
      />
      <PreviewStrip />
      <div className="button-row">
        <button type="button" className="button" onClick={() => setConfirm(true)}>
          Reset appearance to defaults
        </button>
      </div>
      {confirm && (
        <ConfirmDialog
          title="Reset appearance?"
          message="Text size, density, corner style, font, spacing, effects, backdrops, accent, motion and the personality switches go back to their defaults, and the theme goes back to System. Your library is not touched."
          confirmLabel="Reset appearance"
          onCancel={() => setConfirm(false)}
          onConfirm={async () => {
            setConfirm(false);
            try {
              await app.updateSettings({
                interface: { ...ui, ...APPEARANCE_DEFAULTS, appearanceNoteDismissed: true },
                backdrops: {
                  style: 'ambient',
                  intensity: 60,
                  blur: 24,
                  onlyDetail: true,
                  cacheCapMb: s.backdrops.cacheCapMb,
                },
                activeThemeId: 'system',
                look: {
                  accent: 'plum',
                  motion: 'system',
                  celebrations: true,
                  illustrations: true,
                  paperTexture: true,
                  greeting: true,
                },
              });
              app.reloadTheme();
              toast.success('Appearance reset to defaults.');
            } catch (e) {
              toast.error(errorOf(e));
            }
          }}
        />
      )}
    </section>
  );
}

/** One-time note for upgraders: the look got flatter; Round brings the old shape back. */
export function AppearanceUpgradeNote() {
  const app = useApp();
  const toast = useToast();
  const ui = app.settings?.interface;
  if (!ui || ui.appearanceNoteDismissed) return null;
  const set = (p: Partial<InterfaceSettings>) =>
    void app
      .updateSettings({ interface: { ...ui, ...p, appearanceNoteDismissed: true } })
      .catch((e: unknown) => toast.error(errorOf(e)));
  return (
    <Notice kind="info" onDismiss={() => set({})}>
      <p className="notice-title">Maybe Pile looks a little flatter now</p>
      <p>
        Corners are smaller and surfaces use thin borders instead of shadows. Your density choice was kept.
        Prefer the rounder look?{' '}
        <button type="button" className="button button-small" onClick={() => set({ cornerStyle: 'round' })}>
          Use Round corners
        </button>{' '}
        <a href="#/settings/appearance" onClick={() => set({})}>
          Appearance settings
        </a>
      </p>
    </Notice>
  );
}
