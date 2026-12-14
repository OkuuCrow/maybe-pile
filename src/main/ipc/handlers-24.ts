/**
 * 2.4 channel handlers (Expansion Pack 3). Files go through native dialogs run in main;
 * the renderer never supplies a path. Imported shortcut profiles are size-capped and
 * parsed strictly (never evaluated) and returned for preview, not applied.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { z } from 'zod';
import { readSettings } from '../../db/repositories/config-repo';
import { localDate } from '../../domain/dates';
import { KEYS_MAX_BYTES, buildKeysFile, parseKeysFile } from '../../domain/shortcuts';
import type { REQUEST_SCHEMAS_24, ResponseTypes24 } from '../../shared/ipc-contract-24';
import { appError } from '../../shared/result';
import type { FileOpResult } from '../../shared/types';
import type { ServiceContext } from '../services/context';
import { atomicWrite, mapFsError } from '../services/fs-safe';
import type { Pack24Services } from '../services/pack24-services';

type Req<C extends keyof typeof REQUEST_SCHEMAS_24> = z.output<(typeof REQUEST_SCHEMAS_24)[C]>;
export type Handlers24 = {
  [C in keyof typeof REQUEST_SCHEMAS_24]: (p: Req<C>) => Promise<ResponseTypes24[C]> | ResponseTypes24[C];
};

type Filter = { name: string; extensions: string[] };

export interface Deps24 {
  pack24: Pack24Services;
  ctx: ServiceContext;
  platform: {
    saveDialog(opts: { title: string; defaultPath: string; filters: Filter[] }): Promise<string | null>;
    openDialog(opts: { title: string; filters: Filter[] }): Promise<string | null>;
  };
  getExportDir: () => string;
}

const KEYS_FILTER: Filter = { name: 'Maybe Pile shortcuts', extensions: ['mpkeys', 'json'] };

function readCapped(path: string): string {
  let size: number;
  try {
    size = statSync(path).size;
  } catch (e) {
    throw mapFsError(e, basename(path));
  }
  if (size > KEYS_MAX_BYTES) throw appError('TOO_LARGE', 'This file is too large to be a shortcut profile.');
  try {
    const text = readFileSync(path, 'utf8');
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  } catch (e) {
    throw mapFsError(e, basename(path));
  }
}

export function buildHandlers24(d: Deps24): Handlers24 {
  const { tracking: t, airing: a, tags } = d.pack24;
  const today = () => localDate(d.ctx.clock.now());

  async function saveVia(
    title: string,
    defaultName: string,
    filters: Filter[],
    data: string,
  ): Promise<FileOpResult | null> {
    const path = await d.platform.saveDialog({
      title,
      defaultPath: join(d.getExportDir(), defaultName),
      filters,
    });
    if (!path) return null;
    atomicWrite(path, data, { overwrite: existsSync(path) });
    return { fileLabel: basename(path), bytes: Buffer.byteLength(data) };
  }

  return {
    'aspects:list': ({ type, includeArchived }) => t.aspects(type, includeArchived),
    'aspects:save': ({ type, id, name }) => t.saveAspect(type, id, name),
    'aspects:reorder': ({ type, ids }) => t.reorderAspects(type, ids),
    'aspects:archive': ({ id, archived }) => t.archiveAspect(id, archived),
    'aspects:usage': ({ id }) => t.aspectUsage(id),
    'aspects:delete': ({ id }) => t.deleteAspect(id),
    'aspects:forItem': ({ itemId, runNumber }) => t.itemAspects(itemId, runNumber),
    'aspects:setForItem': ({ itemId, runNumber, aspectId, value }) =>
      t.setItemAspect(itemId, runNumber, aspectId, value),
    'aspects:stats': () => t.aspectStats(),

    'highlights:forItem': ({ itemId }) => t.highlights(itemId),
    'highlights:save': (input) => t.saveHighlight(input),
    'highlights:setFavorite': ({ id, favorite }) => t.setHighlightFavorite(id, favorite),
    'highlights:delete': ({ id }) => t.deleteHighlight(id),
    'highlights:restore': (h) => t.restoreHighlight(h),
    'highlights:move': ({ ids, toItemId }) => t.moveHighlights(ids, toItemId),
    'highlights:search': (q) => t.searchHighlights(q),
    'highlights:random': ({ seed }) => t.randomHighlight(seed),
    'highlights:copyText': ({ ids, format, includeSpoilers }) => ({
      text: t.highlightsText(ids, format, includeSpoilers),
    }),
    'highlights:exportFile': ({ ids, format, includeSpoilers }) => {
      const text = t.highlightsText(ids, format, includeSpoilers);
      const md = format === 'markdown';
      return saveVia(
        'Export highlights',
        `maybe-pile-highlights-${today()}.${md ? 'md' : 'txt'}`,
        [md ? { name: 'Markdown', extensions: ['md'] } : { name: 'Text', extensions: ['txt'] }],
        text,
      );
    },

    'experience:options': ({ type, includeArchived }) => t.experienceOptions(type, includeArchived),
    'experience:saveOption': ({ type, kind, id, name }) => t.saveExperienceOption(type, kind, id, name),
    'experience:archiveOption': ({ id, archived }) => t.archiveExperienceOption(id, archived),
    'experience:reorderOptions': ({ type, kind, ids }) => t.reorderExperienceOptions(type, kind, ids),
    'experience:forItem': ({ itemId, runNumber }) => t.itemExperience(itemId, runNumber),
    'experience:setForItem': ({ itemId, runNumber, platformId, formatId, venueNote }) =>
      t.setItemExperience(itemId, runNumber, platformId, formatId, venueNote),
    'experience:stats': ({ year }) => t.experienceStats(year),

    'resume:get': ({ itemId }) => t.resume(itemId),
    'resume:set': ({ itemId, seconds }) => t.setResume(itemId, seconds),
    'resume:clear': ({ itemId }) => t.clearResume(itemId),

    'gaps:forItem': ({ itemId }) => t.gaps(itemId),
    'gaps:dismiss': ({ itemId, key, dismissed }) => t.dismissGap(itemId, key, dismissed),
    'gaps:resolve': ({ itemId, key, action }) => t.resolveGap(itemId, key, action),
    'gaps:review': () => t.gapReviewList(),

    'airing:week': ({ from, to, timeZone, types, inProgressOnly }) =>
      a.week(from, to, timeZone, { types, inProgressOnly }),
    'airing:refresh': () => a.refresh(),
    'airing:markWatched': ({ itemId, season, episode }) => a.markWatched(itemId, season, episode),
    'airing:exportIcs': async ({ from, to, timeZone }) => {
      const ics = a.ics(from, to, timeZone);
      if (ics.count === 0) throw appError('VALIDATION', 'Nothing airs in this range yet.');
      const r = await saveVia(
        'Export airing schedule (.ics)',
        `maybe-pile-airing-${from}.ics`,
        [{ name: 'iCalendar', extensions: ['ics'] }],
        ics.text,
      );
      return r ? { ...r, count: ics.count } : null;
    },

    'tags:list': ({ sort, query }) => tags.list(sort, query),
    'tags:suggest': ({ query, exclude, limit }) => tags.suggest(query, exclude, limit),
    'tags:planRename': ({ id, name }) => tags.planRename(id, name),
    'tags:rename': ({ id, name }) => tags.rename(id, name),
    'tags:mergePreview': ({ ids, survivorId }) => tags.mergePreview(ids, survivorId),
    'tags:merge': ({ ids, survivorId, newName }) => tags.merge(ids, survivorId, newName),
    'tags:delete': ({ id }) => tags.delete(id),
    'tags:unused': () => tags.unused(),
    'tags:cleanupUnused': () => tags.cleanupUnused(),
    'tags:bulk': ({ itemIds, add, remove }) => tags.bulk(itemIds, add, remove),
    'tags:undo': ({ token }) => tags.undoOp(token),

    'shortcuts:exportFile': () => {
      const file = buildKeysFile(readSettings(d.ctx.db()).settings.shortcuts);
      return saveVia(
        'Export keyboard shortcuts',
        'maybe-pile-shortcuts.mpkeys',
        [KEYS_FILTER],
        JSON.stringify(file, null, 2),
      );
    },
    'shortcuts:importFile': async () => {
      const path = await d.platform.openDialog({
        title: 'Import keyboard shortcuts',
        filters: [KEYS_FILTER],
      });
      if (!path) return null;
      const r = parseKeysFile(readCapped(path));
      if (!r.ok) throw appError('VALIDATION', r.message);
      return { settings: r.settings, warnings: r.warnings };
    },
  };
}
