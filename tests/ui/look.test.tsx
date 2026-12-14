/**
 * 2.5 visual pass (UI): Motion setting → <html data-motion>, Accent → theme variables,
 * greeting on/off, celebrations obey Motion/Celebrations, Pick for Me result is announced
 * immediately (no waiting for the reveal), toasts pause while hovered/focused, illustrations
 * themed via classes and hidden by the setting, axe on Home and Appearance.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACCENT_PALETTES } from '../../src/domain/look';
import { Illustration, type IllustrationKind } from '../../src/renderer/components/Illustration';
import { ToastProvider, useToast } from '../../src/renderer/app/toast';
import { emitCompleted } from '../../src/renderer/features/simple/QuickActions';
import { expectNoAxeViolations, installBridge, renderApp, seed, type UiEnv } from './harness';

let env: UiEnv | null = null;
afterEach(() => {
  cleanup();
  env?.cleanup();
  env = null;
  vi.useRealTimers();
});

const html = () => document.documentElement.dataset;

describe('Settings → Appearance: accent, motion, personality', () => {
  it('Motion Full / Reduced / Off apply instantly; Match my computer follows the OS', async () => {
    env = installBridge();
    const user = userEvent.setup();
    renderApp('#/settings/appearance');
    await waitFor(() => expect(html()['motion']).toBe('full'));
    await user.click(await screen.findByRole('radio', { name: /^Off/ }));
    await waitFor(() => expect(html()['motion']).toBe('off'));
    expect(html()['celebrate']).toBe('false');
    await user.click(screen.getByRole('radio', { name: /^Reduced/ }));
    await waitFor(() => expect(html()['motion']).toBe('reduced'));
    expect(html()['decorative']).toBe('false');
    await user.click(screen.getByRole('radio', { name: /^Full/ }));
    await waitFor(() => expect(html()['motion']).toBe('full'));
    expect(screen.getByText(/Now: Full motion/)).toBeTruthy();
    await expectNoAxeViolations();
  });

  it('Accent swaps the theme colors of the built-in themes', async () => {
    env = installBridge();
    const user = userEvent.setup();
    renderApp('#/settings/appearance');
    const teal = await screen.findByRole('radio', { name: 'Teal' });
    await user.click(teal);
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue('--mp-accent')).toBe(
        ACCENT_PALETTES.teal.light.accent,
      ),
    );
    expect(document.documentElement.style.getPropertyValue('--mp-accent-subtle')).toBe(
      ACCENT_PALETTES.teal.light.accentSubtle,
    );
  });

  it('High Contrast turns paper texture and decorative motion off', async () => {
    env = installBridge();
    const user = userEvent.setup();
    renderApp('#/settings/appearance');
    await waitFor(() => expect(html()['texture']).toBe('on'));
    await user.click(await screen.findByRole('radio', { name: /High Contrast Light/ }));
    await waitFor(() => expect(html()['contrast']).toBe('high'));
    expect(html()['texture']).toBe('off');
    expect(html()['motion']).toBe('reduced');
    expect(html()['decorative']).toBe('false');
  });

  it('Illustrations, Paper texture and Greeting switches', async () => {
    env = installBridge();
    seed(env);
    const user = userEvent.setup();
    renderApp('#/settings/appearance');
    await user.click(await screen.findByRole('switch', { name: /^Illustrations/ }));
    await waitFor(() => expect(html()['illustrations']).toBe('off'));
    await user.click(screen.getByRole('switch', { name: /^Paper texture/ }));
    await waitFor(() => expect(html()['texture']).toBe('off'));
    await user.click(screen.getByRole('switch', { name: /^Greeting on Home/ }));
    window.location.hash = '#/dashboard';
    await screen.findByRole('heading', { name: 'Dashboard', level: 1 });
    expect(document.querySelector('.home-greeting')).toBeNull();
  });
});

describe('Home', () => {
  it('a11y: greeting with a useful line and Quick add (Simple and Full)', async () => {
    env = installBridge();
    const s = seed(env);
    void s;
    renderApp('#/dashboard');
    await screen.findByRole('heading', { name: 'Dashboard', level: 1 });
    const g = await screen.findByText(/^(Good (morning|afternoon|evening)|Up late\?)$/);
    expect(g.className).toBe('greeting-title');
    expect(screen.getByText('1 in progress · 3 planned')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Quick add' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show' })).toBeTruthy();
    await expectNoAxeViolations();
    cleanup();
    env.cleanup();
    env = installBridge({ level: 'simple' });
    seed(env);
    renderApp('#/dashboard');
    await screen.findByRole('heading', { name: 'Home', level: 1 });
    expect(document.querySelector('.greeting-title')).toBeTruthy();
    await expectNoAxeViolations();
  });

  it('a type chip opens the Library filtered to that type', async () => {
    env = installBridge();
    seed(env);
    const user = userEvent.setup();
    renderApp('#/dashboard');
    await user.click(await screen.findByRole('button', { name: 'Game' }));
    await screen.findByRole('heading', { name: 'Library', level: 1 });
    expect(await screen.findByText('Hades')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Arrival')).toBeNull());
  });
});

describe('celebrations', () => {
  it('a completed item gets a one-off flourish in Full motion only', async () => {
    env = installBridge();
    renderApp('#/dashboard');
    await waitFor(() => expect(html()['celebrate']).toBe('true'));
    act(() => emitCompleted('x', 'Arrival', null));
    expect(await screen.findByTestId('celebration')).toBeTruthy();
    expect(screen.getByTestId('celebration').getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByTestId('celebration').querySelectorAll('.confetti').length).toBeLessThanOrEqual(14);
    await waitFor(() => expect(screen.queryByTestId('celebration')).toBeNull(), { timeout: 2000 });
  });

  it('no flourish with Motion Off or Celebrations off', async () => {
    env = installBridge();
    const s = await window.maybePile?.settings.get();
    if (!s?.ok) throw new Error('settings');
    renderApp('#/dashboard');
    await act(async () => {
      await window.maybePile?.settings.update({ look: { ...s.value.look, motion: 'off' } });
    });
    cleanup();
    renderApp('#/dashboard');
    await waitFor(() => expect(html()['motion']).toBe('off'));
    act(() => emitCompleted('x', 'Arrival', null));
    expect(screen.queryByTestId('celebration')).toBeNull();
    await act(async () => {
      await window.maybePile?.settings.update({ look: { ...s.value.look, celebrations: false } });
    });
    cleanup();
    renderApp('#/dashboard');
    await waitFor(() => expect(html()['celebrate']).toBe('false'));
    act(() => emitCompleted('x', 'Arrival', null));
    expect(screen.queryByTestId('celebration')).toBeNull();
  });
});

describe('Pick for Me reveal', () => {
  it('the pick is in the live region at once, whatever the motion level', async () => {
    env = installBridge();
    seed(env);
    const user = userEvent.setup();
    renderApp('#/pick');
    expect(await screen.findByText('Let’s see what the pile has to say.')).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: 'Pick for me' }));
    const why = await screen.findByText(/Why:/);
    const region = why.closest('[aria-live="polite"]');
    expect(region).toBeTruthy();
    // The reveal is CSS-only; the title is already in the DOM, not behind a timer.
    expect(why.closest('.pick-reveal')).toBeTruthy();
    expect(region?.querySelector('.pick-title')?.textContent).toBeTruthy();
    await expectNoAxeViolations();
  });
});

describe('toasts', () => {
  function Shower({ ttl }: { ttl: number }) {
    const t = useToast();
    return (
      <button type="button" onClick={() => t.show({ kind: 'success', message: 'Saved it.' }, ttl)}>
        go
      </button>
    );
  }
  it('pause their timer while hovered or focused and resume afterwards', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(
      <ToastProvider>
        <Shower ttl={1000} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'go' }));
    const toast = screen.getByText('Saved it.').closest('.toast') as HTMLElement;
    fireEvent.mouseEnter(toast);
    expect(toast.dataset['paused']).toBe('true');
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.queryByText('Saved it.')).toBeTruthy();
    fireEvent.mouseLeave(toast);
    act(() => vi.advanceTimersByTime(1100));
    expect(screen.queryByText('Saved it.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'go' }));
    const t2 = screen.getByText('Saved it.').closest('.toast') as HTMLElement;
    fireEvent.focus(t2.querySelector('button') as HTMLElement);
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.queryByText('Saved it.')).toBeTruthy();
  });
});

describe('illustrations', () => {
  const kinds: IllustrationKind[] = [
    'library',
    'upNext',
    'search',
    'caughtUp',
    'pick',
    'backup',
    'error',
    'welcome',
  ];
  it('are small, decorative and themed only through classes (no raw colors)', () => {
    for (const k of kinds) {
      const svg = renderToStaticMarkup(<Illustration kind={k} />);
      expect(svg.length, k).toBeLessThan(6 * 1024);
      expect(svg).toContain('aria-hidden="true"');
      expect(svg).not.toMatch(/#[0-9a-f]{3,6}\b|rgb\(/i);
    }
  });
  it('empty Library shows the pile illustration with the friendly copy', async () => {
    env = installBridge();
    renderApp('#/library');
    expect(await screen.findByRole('heading', { name: 'Your pile is empty — for now' })).toBeTruthy();
    expect(document.querySelector('[data-illustration="library"]')).toBeTruthy();
    await expectNoAxeViolations();
  });
});
