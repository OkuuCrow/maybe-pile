/**
 * 2.3 channel handlers (Polish Pack). Folders are chosen with the native dialog in main
 * and referenced by an opaque token; the renderer never supplies a path.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import type { z } from 'zod';
import type { REQUEST_SCHEMAS_23, ResponseTypes23 } from '../../shared/ipc-contract-23';
import { appError } from '../../shared/result';
import type { Pack21Services } from '../services/pack21-services';
import type { Pack23Services } from '../services/pack23-services';

type Req<C extends keyof typeof REQUEST_SCHEMAS_23> = z.output<(typeof REQUEST_SCHEMAS_23)[C]>;
export type Handlers23 = {
  [C in keyof typeof REQUEST_SCHEMAS_23]: (p: Req<C>) => Promise<ResponseTypes23[C]> | ResponseTypes23[C];
};

export interface Deps23 {
  pack23: Pack23Services;
  pack21: Pack21Services;
  platform: { folderDialog(opts: { title: string; defaultPath: string }): Promise<string | null> };
  getExportDir: () => string;
}

export function buildHandlers23(d: Deps23): Handlers23 {
  const p = d.pack23;
  /** token → absolute folder chosen in the native dialog (session only). */
  const folders = new Map<string, string>();
  const folderFor = (token: string): string => {
    const f = folders.get(token);
    if (!f || !existsSync(f) || !statSync(f).isDirectory())
      throw appError('NOT_FOUND', 'That folder is no longer available. Choose it again.');
    return f;
  };
  return {
    'linux:integrationStatus': () => p.linux.status(),
    'linux:integrationPreview': () => p.linux.preview(),
    'linux:integrationApply': async () => {
      try {
        return await p.linux.apply();
      } catch (e) {
        throw appError('VALIDATION', e instanceof Error ? e.message : 'Could not add the menu entry.');
      }
    },
    'linux:integrationRemove': async () => {
      try {
        return await p.linux.remove();
      } catch (e) {
        throw appError('VALIDATION', e instanceof Error ? e.message : 'Could not remove the menu entry.');
      }
    },

    'favorites:set': ({ ids, favorite }) => p.polish.setFavorite(ids, favorite),
    'favorites:list': () => p.polish.favorites(),

    'drops:reasons': ({ includeArchived }) => p.polish.dropReasons(includeArchived),
    'drops:saveReason': ({ id, label }) => p.polish.saveDropReason(id, label),
    'drops:archiveReason': ({ id, archived }) => p.polish.archiveDropReason(id, archived),
    'drops:forItem': ({ itemId }) => p.polish.itemDrop(itemId),
    'drops:setForItems': ({ ids, reasonIds, note }) => p.polish.setItemDrop(ids, reasonIds, note),
    'drops:stats': () => p.polish.dropStats(),

    'waiting:get': ({ itemId }) => p.polish.waiting(itemId),
    'waiting:set': ({ itemId, kind, expectedDate }) => p.polish.setWaiting(itemId, kind, expectedDate),
    'waiting:clear': ({ itemId }) => p.polish.clearWaiting(itemId),
    'waiting:acknowledge': ({ itemId }) => p.polish.acknowledgeNewContent(itemId),
    'waiting:list': () => p.polish.waitingList(),

    'insights:finishBy': ({ itemId }) => p.polish.finishBy(itemId),
    'insights:onThisDay': () => p.polish.onThisDay(),
    'insights:weekend': (input) => p.polish.weekendPlan(input),

    'limits:status': () => p.polish.limitStatus(),
    'limits:checkStart': ({ itemId }) => p.polish.checkStart(itemId),
    'limits:inProgress': ({ type, excludeId }) => p.polish.inProgressOfType(type, excludeId),

    'mdExport:chooseFolder': async () => {
      const f = await d.platform.folderDialog({
        title: 'Export to Markdown — choose a folder',
        defaultPath: d.getExportDir(),
      });
      if (!f) return null;
      const token = randomUUID();
      folders.set(token, f);
      return { token, label: basename(f) || f };
    },
    'mdExport:preview': ({ token, ...o }) => p.markdown.preview(folderFor(token), o),
    'mdExport:write': ({ token, ...o }) => p.markdown.write(folderFor(token), o),

    'linkAdd:resolve': ({ text, typeHint }) => p.linkAdd.resolve(text, typeHint),
  };
}
