/** Request schemas + response types for the 2.3 channels (merged into ipc-contract.ts). */
import { z } from 'zod';
import { WAITING_KINDS, type LimitCheck } from '../domain/polish';
import type { FinishByResult } from '../domain/finish-by';
import type { OnThisDayGroup } from '../domain/on-this-day';
import type { WeekendPlan } from '../domain/weekend-plan';
import { IdSchema, IsoDateSchema, MediaTypeSchema } from './schemas';
import type { ItemSummary } from './types';
import type { MediaType } from './enums';

const none = z.undefined();
const byItem = z.strictObject({ itemId: IdSchema });
const ids = z.array(IdSchema).min(1).max(5000);

export const MdExportOptionsSchema = z.strictObject({
  token: z.string().uuid(),
  ids: z.array(IdSchema).max(50_000).nullable(),
  layout: z.enum(['per-item', 'combined']),
  includeNotes: z.boolean(),
  includeJournal: z.boolean(),
  /** 2.4 §2: highlights are exported only when the user opts in. */
  includeHighlights: z.boolean().default(false),
  includeSpoilers: z.boolean(),
  includePrivate: z.boolean(),
  copyArtwork: z.boolean(),
});

export const REQUEST_SCHEMAS_23 = {
  'linux:integrationStatus': none,
  'linux:integrationPreview': none,
  'linux:integrationApply': none,
  'linux:integrationRemove': none,
  'favorites:set': z.strictObject({ ids, favorite: z.boolean() }),
  'favorites:list': none,
  'drops:reasons': z.strictObject({ includeArchived: z.boolean() }),
  'drops:saveReason': z.strictObject({ id: IdSchema.nullable(), label: z.string().min(1).max(40) }),
  'drops:archiveReason': z.strictObject({ id: IdSchema, archived: z.boolean() }),
  'drops:forItem': byItem,
  'drops:setForItems': z.strictObject({
    ids,
    reasonIds: z.array(IdSchema).max(30),
    note: z.string().max(140).nullable(),
  }),
  'drops:stats': none,
  'waiting:get': byItem,
  'waiting:set': z.strictObject({
    itemId: IdSchema,
    kind: z.enum(WAITING_KINDS),
    expectedDate: IsoDateSchema.nullable(),
  }),
  'waiting:clear': byItem,
  'waiting:acknowledge': byItem,
  'waiting:list': none,
  'insights:finishBy': byItem,
  'insights:onThisDay': none,
  'insights:weekend': z.strictObject({
    blocks: z
      .array(
        z.strictObject({
          label: z.string().min(1).max(30),
          minutes: z
            .number()
            .int()
            .min(0)
            .max(24 * 60),
        }),
      )
      .min(1)
      .max(7),
    types: z.array(MediaTypeSchema).max(5).nullable(),
    moodId: IdSchema.nullable(),
    manual: z.record(IdSchema, z.number().int().min(1).max(100_000)),
    seed: z
      .number()
      .int()
      .min(0)
      .max(2 ** 31 - 1),
  }),
  'limits:status': none,
  'limits:checkStart': byItem,
  'limits:inProgress': z.strictObject({ type: MediaTypeSchema, excludeId: IdSchema.nullable() }),
  'mdExport:chooseFolder': none,
  'mdExport:preview': MdExportOptionsSchema,
  'mdExport:write': MdExportOptionsSchema,
  'linkAdd:resolve': z.strictObject({
    text: z.string().min(1).max(2048),
    typeHint: MediaTypeSchema.nullable(),
  }),
} as const;

export interface DropReasonView {
  id: string;
  key: string | null;
  label: string;
  archived: boolean;
  count: number;
}
export interface ItemDropView {
  reasons: { id: string; label: string; archived: boolean }[];
  note: string | null;
}
export interface WaitingView {
  kind: (typeof WAITING_KINDS)[number];
  expectedDate: string | null;
  newContentAt: string | null;
  newContentSummary: string | null;
  createdAt: string;
}
export interface IntegrationStatusView {
  state: 'unavailable' | 'none' | 'ok' | 'moved' | 'foreign';
  appImagePath: string | null;
  desktopFile: string | null;
  currentTarget: string | null;
}
export interface PlannedFileView {
  path: string;
  kind: 'desktop' | 'icon';
  content: string | null;
  source: string | null;
}
export interface MdPreviewView {
  files: number;
  bytes: number;
  conflicts: { wanted: string; savedAs: string }[];
  sample: string | null;
}
export type LinkResolveResult =
  | { status: 'invalid'; message: string }
  | {
      status: 'found';
      source: string;
      canonical: string;
      ref: { providerId: string; id: string; type: MediaType };
      externalId: { kind: string; value: string } | null;
      note: string | null;
    }
  | {
      status: 'manual';
      source: string;
      canonical: string;
      type: MediaType | null;
      titleHint: string | null;
      externalId: { kind: string; value: string } | null;
      message: string;
    }
  | {
      status: 'hint';
      source: string;
      canonical: string;
      type: MediaType | null;
      titleHint: string;
      message: string;
    };

export interface ResponseTypes23 {
  'linux:integrationStatus': IntegrationStatusView;
  'linux:integrationPreview': PlannedFileView[];
  'linux:integrationApply': IntegrationStatusView;
  'linux:integrationRemove': IntegrationStatusView;
  'favorites:set': { changed: number };
  'favorites:list': ItemSummary[];
  'drops:reasons': DropReasonView[];
  'drops:saveReason': DropReasonView[];
  'drops:archiveReason': DropReasonView[];
  'drops:forItem': ItemDropView;
  'drops:setForItems': { changed: number };
  'drops:stats': { label: string; count: number }[];
  'waiting:get': WaitingView | null;
  'waiting:set': WaitingView;
  'waiting:clear': null;
  'waiting:acknowledge': WaitingView | null;
  'waiting:list': ItemSummary[];
  'insights:finishBy': FinishByResult & { unitLabel: string | null };
  'insights:onThisDay': OnThisDayGroup[];
  'insights:weekend': WeekendPlan & { unknown: { id: string; title: string; type: MediaType }[] };
  'limits:status': { type: MediaType; limit: number; inProgress: number }[];
  'limits:checkStart': LimitCheck | null;
  'limits:inProgress': ItemSummary[];
  'mdExport:chooseFolder': { token: string; label: string } | null;
  'mdExport:preview': MdPreviewView;
  'mdExport:write': { written: number; covers: number; skipped: string[] };
  'linkAdd:resolve': LinkResolveResult;
}
