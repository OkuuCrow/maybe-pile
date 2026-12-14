/** Request schemas + response types for the 2.4 channels (merged into ipc-contract.ts). */
import { z } from 'zod';
import type { MergePreview, RenamePlan, Suggestion } from '../domain/tag-manager';
import type { ShortcutSettings } from '../domain/shortcuts';
import { IdSchema, IsoDateSchema, IsoDateTimeSchema, MediaTypeSchema } from './schemas';
import type { FileOpResult, ItemSummary } from './types';
import type { MediaType } from './enums';
import type {
  AiringRefreshResult,
  AiringWeekView,
  AspectView,
  ExperienceOptionView,
  HighlightListItem,
  HighlightView,
  ItemAspectsView,
  ItemExperienceView,
  ItemGapsView,
  ResumeView,
  TagOpResult,
  TagView,
} from './views-24';

const none = z.undefined();
const byItem = z.strictObject({ itemId: IdSchema });
const runNumber = z.number().int().min(1).max(1000).nullable();
/** Raw text caps are generous; the services trim and enforce the real limits with field errors. */
const longText = z.string().max(4000);
const LOCATION_KINDS = ['page', 'chapter', 'timestamp', 'episode', 'other'] as const;
const OPTION_KIND = z.enum(['platform', 'format']);
const TagIdSchema = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const tagName = z.string().max(400);
const timeZone = z.string().min(1).max(64);
const exportFormat = z.enum(['markdown', 'text']);

export const HighlightInputSchema = z.strictObject({
  id: IdSchema.nullable(),
  itemId: IdSchema,
  text: longText,
  locationKind: z.enum(LOCATION_KINDS).nullable(),
  locationValue: z.string().max(400).nullable(),
  note: longText.nullable(),
  favorite: z.boolean(),
  spoiler: z.boolean().nullable(),
});

/** A deleted highlight handed back for Undo (shape of HighlightView). */
export const HighlightRestoreSchema = z.strictObject({
  id: IdSchema,
  itemId: IdSchema,
  runNumber,
  text: longText,
  locationKind: z.enum(LOCATION_KINDS).nullable(),
  locationValue: z.string().max(400).nullable(),
  note: longText.nullable(),
  favorite: z.boolean(),
  spoiler: z.boolean(),
  shielded: z.boolean(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});

export const HighlightQuerySchema = z.strictObject({
  text: z.string().max(200),
  types: z.array(MediaTypeSchema).max(5),
  favoritesOnly: z.boolean(),
  itemId: IdSchema.nullable(),
  from: IsoDateSchema.nullable(),
  to: IsoDateSchema.nullable(),
  offset: z.number().int().min(0).max(1_000_000),
  limit: z.number().int().min(1).max(500),
});

const highlightIds = z.array(IdSchema).min(1).max(5000);

export const REQUEST_SCHEMAS_24 = {
  'aspects:list': z.strictObject({ type: MediaTypeSchema.nullable(), includeArchived: z.boolean() }),
  'aspects:save': z.strictObject({
    type: MediaTypeSchema,
    id: IdSchema.nullable(),
    name: z.string().max(200),
  }),
  'aspects:reorder': z.strictObject({ type: MediaTypeSchema, ids: z.array(IdSchema).min(1).max(200) }),
  'aspects:archive': z.strictObject({ id: IdSchema, archived: z.boolean() }),
  'aspects:usage': z.strictObject({ id: IdSchema }),
  'aspects:delete': z.strictObject({ id: IdSchema }),
  'aspects:forItem': z.strictObject({ itemId: IdSchema, runNumber }),
  'aspects:setForItem': z.strictObject({
    itemId: IdSchema,
    runNumber,
    aspectId: IdSchema,
    value: z.number().int().min(1).max(10).nullable(),
  }),
  'aspects:stats': none,

  'highlights:forItem': byItem,
  'highlights:save': HighlightInputSchema,
  'highlights:setFavorite': z.strictObject({ id: IdSchema, favorite: z.boolean() }),
  'highlights:delete': z.strictObject({ id: IdSchema }),
  'highlights:restore': HighlightRestoreSchema,
  'highlights:move': z.strictObject({ ids: highlightIds, toItemId: IdSchema }),
  'highlights:search': HighlightQuerySchema,
  'highlights:random': z.strictObject({
    seed: z
      .number()
      .int()
      .min(0)
      .max(2 ** 31 - 1),
  }),
  'highlights:copyText': z.strictObject({
    ids: highlightIds,
    format: exportFormat,
    includeSpoilers: z.boolean(),
  }),
  'highlights:exportFile': z.strictObject({
    ids: highlightIds,
    format: exportFormat,
    includeSpoilers: z.boolean(),
  }),

  'experience:options': z.strictObject({ type: MediaTypeSchema.nullable(), includeArchived: z.boolean() }),
  'experience:saveOption': z.strictObject({
    type: MediaTypeSchema,
    kind: OPTION_KIND,
    id: IdSchema.nullable(),
    name: z.string().max(200),
  }),
  'experience:archiveOption': z.strictObject({ id: IdSchema, archived: z.boolean() }),
  'experience:reorderOptions': z.strictObject({
    type: MediaTypeSchema,
    kind: OPTION_KIND,
    ids: z.array(IdSchema).min(1).max(500),
  }),
  'experience:forItem': z.strictObject({ itemId: IdSchema, runNumber }),
  'experience:setForItem': z.strictObject({
    itemId: IdSchema,
    runNumber,
    platformId: IdSchema.nullable(),
    formatId: IdSchema.nullable(),
    venueNote: z.string().max(400).nullable(),
  }),
  'experience:stats': z.strictObject({ year: z.number().int().min(1900).max(3000).nullable() }),

  'resume:get': byItem,
  'resume:set': z.strictObject({ itemId: IdSchema, seconds: z.number().int().min(0).max(86_400) }),
  'resume:clear': byItem,

  'gaps:forItem': byItem,
  'gaps:dismiss': z.strictObject({
    itemId: IdSchema,
    key: z.string().min(1).max(120),
    dismissed: z.boolean(),
  }),
  'gaps:resolve': z.strictObject({
    itemId: IdSchema,
    key: z.string().min(1).max(120),
    action: z.enum(['watched', 'skipped']),
  }),
  'gaps:review': none,

  'airing:week': z.strictObject({
    from: IsoDateSchema,
    to: IsoDateSchema,
    timeZone,
    types: z.array(z.enum(['tv', 'anime'])).max(2),
    inProgressOnly: z.boolean(),
  }),
  'airing:refresh': none,
  'airing:markWatched': z.strictObject({
    itemId: IdSchema,
    season: z.number().int().min(0).max(10_000),
    episode: z.number().int().min(0).max(100_000),
  }),
  'airing:exportIcs': z.strictObject({ from: IsoDateSchema, to: IsoDateSchema, timeZone }),

  'tags:list': z.strictObject({ sort: z.enum(['name', 'count', 'recent']), query: z.string().max(200) }),
  'tags:suggest': z.strictObject({
    query: z.string().max(200),
    exclude: z.array(tagName).max(200),
    limit: z.number().int().min(1).max(50),
  }),
  'tags:planRename': z.strictObject({ id: TagIdSchema, name: tagName }),
  'tags:rename': z.strictObject({ id: TagIdSchema, name: tagName }),
  'tags:mergePreview': z.strictObject({ ids: z.array(TagIdSchema).min(2).max(500), survivorId: TagIdSchema }),
  'tags:merge': z.strictObject({
    ids: z.array(TagIdSchema).min(2).max(500),
    survivorId: TagIdSchema,
    newName: tagName.nullable(),
  }),
  'tags:delete': z.strictObject({ id: TagIdSchema }),
  'tags:unused': none,
  'tags:cleanupUnused': none,
  'tags:bulk': z.strictObject({
    itemIds: z.array(IdSchema).min(1).max(50_000),
    add: z.array(tagName).max(100),
    remove: z.array(tagName).max(100),
  }),
  'tags:undo': z.strictObject({ token: z.string().uuid() }),

  'shortcuts:exportFile': none,
  'shortcuts:importFile': none,
} as const;

export interface ResponseTypes24 {
  'aspects:list': AspectView[];
  'aspects:save': AspectView[];
  'aspects:reorder': AspectView[];
  'aspects:archive': AspectView[];
  'aspects:usage': { items: number; values: number };
  'aspects:delete': AspectView[];
  'aspects:forItem': ItemAspectsView;
  'aspects:setForItem': ItemAspectsView;
  'aspects:stats': {
    type: MediaType;
    aspects: { id: string; name: string; average: number; count: number }[];
  }[];

  'highlights:forItem': HighlightView[];
  'highlights:save': HighlightView;
  'highlights:setFavorite': HighlightView;
  'highlights:delete': HighlightView;
  'highlights:restore': HighlightView;
  'highlights:move': { moved: number };
  'highlights:search': { total: number; items: HighlightListItem[] };
  'highlights:random': HighlightListItem | null;
  'highlights:copyText': { text: string };
  'highlights:exportFile': FileOpResult | null;

  'experience:options': ExperienceOptionView[];
  'experience:saveOption': ExperienceOptionView[];
  'experience:archiveOption': ExperienceOptionView[];
  'experience:reorderOptions': ExperienceOptionView[];
  'experience:forItem': ItemExperienceView;
  'experience:setForItem': ItemExperienceView;
  'experience:stats': { type: MediaType; kind: string; name: string; count: number }[];

  'resume:get': ResumeView | null;
  'resume:set': { resume: ResumeView | null; suggestion: 'in_progress' | null };
  'resume:clear': null;

  'gaps:forItem': ItemGapsView;
  'gaps:dismiss': ItemGapsView;
  'gaps:resolve': ItemGapsView;
  'gaps:review': ItemSummary[];

  'airing:week': AiringWeekView;
  'airing:refresh': AiringRefreshResult;
  'airing:markWatched': { episodeId: string };
  'airing:exportIcs': (FileOpResult & { count: number }) | null;

  'tags:list': TagView[];
  'tags:suggest': Suggestion[];
  'tags:planRename': RenamePlan;
  'tags:rename': TagOpResult;
  'tags:mergePreview': MergePreview;
  'tags:merge': TagOpResult;
  'tags:delete': TagOpResult;
  'tags:unused': TagView[];
  'tags:cleanupUnused': TagOpResult & { removed: number };
  'tags:bulk': TagOpResult;
  'tags:undo': { restored: boolean; tags: TagView[] };

  'shortcuts:exportFile': FileOpResult | null;
  /** Parsed and validated, not applied: the renderer previews it, then saves via settings:update. */
  'shortcuts:importFile': { settings: ShortcutSettings; warnings: string[] } | null;
}
