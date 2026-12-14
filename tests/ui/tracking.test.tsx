/**
 * 2.4 Expansion Pack 3 UI: item panels (resume point in Simple Mode, highlights via the
 * remappable H key, gaps), the Highlights / Airing / Review gaps / Tag manager screens,
 * Settings → Keyboard (record, conflict, reset), tag autocomplete, and axe checks on each.
 */
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { readSettings } from '../../src/db/repositories/config-repo';
import { expectNoAxeViolations, installBridge, renderApp, seed, type UiEnv } from './harness';

let env: UiEnv | null = null;
afterEach(() => {
  cleanup();
  env?.cleanup();
  env = null;
  localStorage.clear();
});

const settingsOf = (e: UiEnv) => readSettings(e.ctx.db()).settings;

describe('item page panels', () => {
  it('movie resume point is shown in Simple Mode as "Where I stopped" and saves a typed time', async () => {
    env = installBridge({ level: 'simple' });
    const s = seed(env);
    const user = userEvent.setup();
    renderApp(`#/item/${s.movie.id}`);
    expect(await screen.findByRole('heading', { name: 'Where I stopped' })).toBeTruthy();
    // Advanced panels stay out of Simple Mode.
    expect(screen.queryByRole('heading', { name: 'Rate aspects' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Highlights' })).toBeNull();
    await user.type(screen.getByLabelText(/Paused at/), '1:02:03');
    await user.click(screen.getByRole('button', { name: 'Save resume point' }));
    await waitFor(() => expect(env?.pack24.tracking.resume(s.movie.id)?.seconds).toBe(3723));
    await expectNoAxeViolations();
  });

  it('H opens "Add highlight" (remappable) and the saved highlight is listed', async () => {
    env = installBridge();
    const s = seed(env);
    const user = userEvent.setup();
    renderApp(`#/item/${s.book.id}`);
    await screen.findByRole('heading', { name: 'Highlights' });
    await user.keyboard('h');
    const dialog = await screen.findByRole('dialog', { name: 'Add highlight' });
    await user.type(within(dialog).getByLabelText(/^Highlight/), 'The Beauty of the House is immeasurable');
    await user.click(within(dialog).getByRole('button', { name: 'Save highlight' }));
    await waitFor(() => expect(env?.pack24.tracking.highlights(s.book.id)).toHaveLength(1));
    expect(await screen.findByText(/The Beauty of the House/)).toBeTruthy();
    await expectNoAxeViolations();
  });

  it('a show with a skipped episode shows the gap badge and the Gaps panel can mark it watched', async () => {
    env = installBridge();
    const s = seed(env);
    const eps = env.library.get(s.tv.id).seasons[0]?.episodes ?? [];
    env.progress.toggleEpisodes({
      itemId: s.tv.id,
      episodeIds: [eps[1]?.id ?? ''],
      watched: true,
      scope: 'episode',
    });
    const user = userEvent.setup();
    renderApp(`#/item/${s.tv.id}`);
    expect(await screen.findByRole('link', { name: /1 gap/ })).toBeTruthy();
    const panel = (await screen.findByRole('heading', { name: 'Gaps' })).closest('section') as HTMLElement;
    await user.click(await within(panel).findByRole('button', { name: 'Mark watched' }));
    await waitFor(() =>
      expect(env?.library.get(s.tv.id).seasons[0]?.episodes.every((e) => e.watched)).toBe(true),
    );
    expect(await within(panel).findByText(/caught up/)).toBeTruthy();
  });
});

describe('2.4 screens', () => {
  it('Highlights page searches and passes axe', async () => {
    env = installBridge();
    const s = seed(env);
    env.pack24.tracking.saveHighlight({
      id: null,
      itemId: s.book.id,
      text: 'A quiet hall of statues',
      locationKind: 'page',
      locationValue: '12',
      note: null,
      favorite: true,
      spoiler: false,
    });
    renderApp('#/highlights');
    expect(await screen.findByRole('heading', { name: 'Highlights', level: 1 })).toBeTruthy();
    expect(await screen.findByText(/A quiet hall of statues/)).toBeTruthy();
    await expectNoAxeViolations();
  });

  it('Airing page: 7-day grid with arrow-key navigation, offline-safe, passes axe', async () => {
    env = installBridge();
    seed(env);
    const user = userEvent.setup();
    renderApp('#/airing');
    const grid = await screen.findByRole('grid', { name: 'Airing this week' });
    const cells = within(grid).getAllByRole('gridcell');
    expect(cells).toHaveLength(7);
    const start = cells.findIndex((c) => c.tabIndex === 0);
    cells[start]?.focus();
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(cells[6]);
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(cells[0]);
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(cells[1]);
    await user.click(screen.getByRole('button', { name: 'Agenda list' }));
    await waitFor(() => expect(settingsOf(env as UiEnv).tracking.airing.view).toBe('agenda'));
    await expectNoAxeViolations();
  });

  it('Review gaps steps through items; W marks the first gap watched', async () => {
    env = installBridge();
    const s = seed(env);
    const eps = env.library.get(s.tv.id).seasons[0]?.episodes ?? [];
    env.progress.toggleEpisodes({
      itemId: s.tv.id,
      episodeIds: [eps[1]?.id ?? ''],
      watched: true,
      scope: 'episode',
    });
    const user = userEvent.setup();
    renderApp('#/gaps');
    expect(await screen.findByRole('link', { name: 'Severance' })).toBeTruthy();
    await screen.findByRole('button', { name: 'Mark watched' });
    await expectNoAxeViolations();
    await user.keyboard('w');
    await waitFor(() =>
      expect(env?.library.get(s.tv.id).seasons[0]?.episodes.every((e) => e.watched)).toBe(true),
    );
  });

  it('Tag manager renames with Undo and passes axe', async () => {
    env = installBridge();
    const s = seed(env);
    const user = userEvent.setup();
    renderApp('#/tags');
    await screen.findByRole('rowheader', { name: 'sci-fi' });
    await expectNoAxeViolations();
    await user.click(screen.getByRole('button', { name: 'Rename sci-fi' }));
    const dialog = await screen.findByRole('dialog', { name: /Rename/ });
    const input = within(dialog).getByLabelText('New name');
    await user.clear(input);
    await user.type(input, 'Science fiction');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(env?.library.get(s.movie.id).personal.tags).toEqual(['Science fiction']));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(env?.library.get(s.movie.id).personal.tags).toEqual(['sci-fi']));
  });

  it('tag autocomplete offers existing tags as a listbox', async () => {
    env = installBridge();
    const s = seed(env);
    const user = userEvent.setup();
    renderApp(`#/item/${s.book.id}`);
    await user.click(await screen.findByRole('button', { name: 'Edit details' }));
    const combo = await screen.findByRole('combobox', { name: 'Tags' });
    await user.type(combo, 'sc');
    const list = await screen.findByRole('listbox', { name: 'Tags suggestions' });
    expect(within(list).getByRole('option', { name: 'sci-fi' })).toBeTruthy();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(await screen.findByRole('button', { name: 'Remove sci-fi' })).toBeTruthy();
  });
});

describe('Settings → Keyboard', () => {
  it('records a new binding, offers Replace on a conflict, resets, and passes axe', async () => {
    env = installBridge();
    seed(env);
    const user = userEvent.setup();
    renderApp('#/settings/keyboard');
    await screen.findByRole('heading', { name: 'Everywhere' });
    await expectNoAxeViolations();

    await user.click(screen.getByRole('button', { name: 'Add a shortcut for Add a new item' }));
    await user.keyboard('{Control>}{Shift>}j{/Shift}{/Control}');
    await waitFor(() =>
      expect(settingsOf(env as UiEnv).shortcuts.overrides['new-item']).toContain('Mod+Shift+J'),
    );

    // Ctrl+K belongs to the command palette: a conflict dialog appears.
    await user.click(screen.getByRole('button', { name: 'Add a shortcut for Add a new item' }));
    await user.keyboard('{Control>}k{/Control}');
    const dlg = await screen.findByRole('alertdialog', { name: 'Shortcut already in use' });
    await user.click(within(dlg).getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(settingsOf(env as UiEnv).shortcuts.overrides['command-palette']).toEqual([]));

    // Reserved keys are refused with the reason.
    await user.click(screen.getByRole('button', { name: 'Add a shortcut for Open the command palette' }));
    await user.keyboard('{Control>}c{/Control}');
    expect(await screen.findByText(/reserved \(Copy\)/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Reset all to profile' }));
    await user.click(await screen.findByRole('button', { name: 'Reset all' }));
    await waitFor(() => expect(settingsOf(env as UiEnv).shortcuts.overrides).toEqual({}));
  });

  it('turning single-key shortcuts off stops N from opening Add', async () => {
    env = installBridge();
    seed(env);
    const user = userEvent.setup();
    renderApp('#/settings/keyboard');
    await user.click(await screen.findByRole('checkbox', { name: /Allow single-key shortcuts/ }));
    await waitFor(() => expect(settingsOf(env as UiEnv).shortcuts.singleKeys).toBe(false));
    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard('n');
    expect(screen.queryByRole('dialog', { name: /Add/ })).toBeNull();
  });
});
