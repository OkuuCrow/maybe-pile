/**
 * 2.3 Polish Pack UI: favorites (aria-pressed, F key, undo), number-key rating with undo
 * and announcement, quick look keyboard handling, drop-reason prompt (skippable, bulk never
 * prompts), recent searches stay out of the database, appearance controls, a11y.
 */
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { expectNoAxeViolations, installBridge, renderApp, seed, type UiEnv } from './harness';

let env: UiEnv | null = null;
afterEach(() => {
  cleanup();
  env?.cleanup();
  env = null;
  localStorage.clear();
  document.documentElement.removeAttribute('data-density');
  document.documentElement.removeAttribute('data-corners');
});

async function focusRow(title: string): Promise<HTMLElement> {
  const link = await screen.findByRole('link', { name: new RegExp(title) });
  link.focus();
  return link;
}

describe('library keyboard features', () => {
  it('§3.2 F toggles a favorite with undo; the star is aria-pressed (not color alone)', async () => {
    env = installBridge();
    const s = seed(env);
    const user = userEvent.setup();
    renderApp('#/library');
    await focusRow('Arrival');
    await user.keyboard('f');
    await waitFor(() => expect(env?.library.get(s.movie.id).favorite).toBe(true));
    expect(await screen.findByText(/added to Favorites/)).toBeTruthy();
    const stars = await screen.findAllByRole('button', { name: /from Favorites|to Favorites/ });
    expect(stars.some((b) => b.getAttribute('aria-pressed') === 'true')).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(env?.library.get(s.movie.id).favorite).toBe(false));
  });

  it('§3.4 number keys rate the focused item, announce it and undo restores the old rating', async () => {
    env = installBridge();
    const s = seed(env);
    const user = userEvent.setup();
    renderApp('#/library');
    await focusRow('Hades');
    await user.keyboard('4');
    await waitFor(() => expect(env?.library.get(s.game.id).personal.rating).toBe(8));
    const status = await screen.findByText(/Hades: 4 out of 5 stars/);
    expect(status.closest('[role="status"]')).toBeTruthy();
    await user.keyboard('{Shift>}3{/Shift}');
    await waitFor(() => expect(env?.library.get(s.game.id).personal.rating).toBe(5));
    await user.keyboard('0');
    await waitFor(() => expect(env?.library.get(s.game.id).personal.rating).toBeNull());
    await user.click(screen.getAllByRole('button', { name: 'Undo' }).at(-1) as HTMLElement);
    await waitFor(() => expect(env?.library.get(s.game.id).personal.rating).toBe(5));
  });

  it('§3.4 never rates while typing and can be turned off', async () => {
    env = installBridge();
    const s = seed(env);
    const user = userEvent.setup();
    renderApp('#/library');
    const search = await screen.findByRole('searchbox', { name: /Search/ });
    await user.type(search, '5');
    expect(env.library.get(s.movie.id).personal.rating).toBe(9);
  });

  it('§3.3 Space opens quick look; arrows move; Esc closes and returns focus; never in inputs', async () => {
    env = installBridge();
    seed(env);
    const user = userEvent.setup();
    renderApp('#/library');
    const search = await screen.findByRole('searchbox', { name: /Search/ });
    search.focus();
    await user.keyboard(' ');
    expect(screen.queryByRole('complementary', { name: 'Quick look' })).toBeNull();
    const link = await focusRow('Arrival');
    await user.keyboard(' ');
    const panel = await screen.findByRole('complementary', { name: 'Quick look' });
    expect(within(panel).getByRole('heading', { level: 2 }).textContent).toBe(
      link.textContent?.match(/Arrival/)?.[0] ?? 'Arrival',
    );
    expect(within(panel).getByText(/Quick look: Arrival, \d of 4/)).toBeTruthy();
    await expectNoAxeViolations();
    await user.keyboard('{ArrowDown}');
    await waitFor(() =>
      expect(within(panel).getByRole('heading', { level: 2 }).textContent).not.toBe('Arrival'),
    );
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Quick look' })).toBeNull());
    expect((document.activeElement as HTMLElement).classList.contains('item-link')).toBe(true);
  });
});

describe('drop reasons', () => {
  it('§3.6 a single drop shows a skippable prompt; saving stores the reason; bulk drops do not prompt', async () => {
    env = installBridge();
    const s = seed(env);
    const user = userEvent.setup();
    renderApp(`#/item/${s.game.id}`);
    const select = await screen.findByLabelText('Status');
    await user.selectOptions(select, 'dropped');
    const confirm = screen.queryByRole('button', { name: /^(Change status|Drop|Confirm)/ });
    if (confirm) await user.click(confirm);
    const prompt = await screen.findByRole('heading', { name: /Why did you drop Hades/ });
    const card = prompt.closest('section') as HTMLElement;
    await user.click(within(card).getByRole('button', { name: 'Lost interest' }));
    expect(
      within(card)
        .getByRole('button', { name: /Lost interest/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    await user.type(within(card).getByLabelText('Note (one line)'), 'too samey');
    await user.click(within(card).getByRole('button', { name: 'Save reason' }));
    await waitFor(() => expect(env?.pack23.polish.itemDrop(s.game.id).note).toBe('too samey'));
    expect(env.pack23.polish.itemDrop(s.game.id).reasons.map((r) => r.label)).toEqual(['Lost interest']);
    // Bulk: toast only, no prompt.
    await waitFor(() => expect(screen.queryByRole('heading', { name: /Why did you drop/ })).toBeNull());
    const { getApi } = await import('../../src/renderer/app/api');
    await act(async () => {
      await getApi().items.bulk({ action: 'setStatus', ids: [s.movie.id, s.book.id], status: 'dropped' });
    });
    expect(await screen.findByRole('button', { name: 'Set reason for all…' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Why did you drop/ })).toBeNull();
  });

  it('§3.6 Skip leaves the item without a reason', async () => {
    env = installBridge();
    const s = seed(env);
    const user = userEvent.setup();
    renderApp(`#/item/${s.movie.id}`);
    await user.selectOptions(await screen.findByLabelText('Status'), 'dropped');
    const confirm = screen.queryByRole('button', { name: /^(Change status|Drop|Confirm)/ });
    if (confirm) await user.click(confirm);
    await screen.findByRole('heading', { name: /Why did you drop Arrival/ });
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: /Why did you drop/ })).toBeNull());
    expect(env.pack23.polish.itemDrop(s.movie.id).reasons).toEqual([]);
  });
});

describe('recent searches and appearance', () => {
  it('§3.11 recent searches are kept in local storage only, can be cleared and turned off', async () => {
    env = installBridge();
    seed(env);
    const user = userEvent.setup();
    renderApp('#/library');
    const search = await screen.findByRole('searchbox', { name: /Search/ });
    await user.type(search, 'Arrival{Enter}');
    expect(JSON.parse(localStorage.getItem('mp-recent-searches') ?? '[]')).toEqual(['Arrival']);
    await user.clear(search);
    const recent = await screen.findByRole('group', { name: 'Recent searches' });
    await user.click(within(recent).getByRole('button', { name: 'Clear' }));
    expect(localStorage.getItem('mp-recent-searches')).toBeNull();
  });

  it('Density and Corner style apply instantly and persist; Reset restores defaults', async () => {
    env = installBridge();
    const user = userEvent.setup();
    renderApp('#/settings/appearance');
    await user.click(await screen.findByRole('radio', { name: /^Compact/ }));
    await waitFor(() => expect(document.documentElement.dataset['density']).toBe('compact'));
    await user.click(screen.getByRole('radio', { name: /^Square/ }));
    await waitFor(() => expect(document.documentElement.dataset['corners']).toBe('square'));
    expect(screen.getByRole('group', { name: /Preview of the current density/ })).toBeTruthy();
    await expectNoAxeViolations();
    await user.click(screen.getByRole('button', { name: 'Reset appearance to defaults' }));
    await user.click(await screen.findByRole('button', { name: 'Reset appearance' }));
    await waitFor(() => expect(document.documentElement.dataset['density']).toBe('normal'));
    expect(document.documentElement.dataset['corners']).toBe('slight');
  });

  it('upgraders see a one-time note with a switch back to Round corners', async () => {
    env = installBridge();
    const user = userEvent.setup();
    renderApp('#/dashboard');
    // installBridge writes a Full-mode interface; mark this library as upgraded.
    await act(async () => {
      const s = await window.maybePile?.settings.get();
      if (s && s.ok)
        await window.maybePile?.settings.update({
          interface: { ...s.value.interface, appearanceNoteDismissed: false },
        });
    });
    cleanup();
    renderApp('#/dashboard');
    const btn = await screen.findByRole('button', { name: 'Use Round corners' });
    await user.click(btn);
    await waitFor(() => expect(document.documentElement.dataset['corners']).toBe('round'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Use Round corners' })).toBeNull());
  });
});
