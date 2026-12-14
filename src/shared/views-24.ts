/**
 * View types for the 2.4 (Expansion Pack 3) channels. Shared by main and the renderer;
 * type-only so the renderer bundle gains nothing.
 */
import type { AiringSourceId } from '../domain/airing';
import type { Gap } from '../domain/gaps';
import type { ResumeProgress } from '../domain/resume-point';
import type { TagRow } from '../domain/tag-manager';
import type { MediaType, Status } from './enums';

/* ============================================================ tracking (§1–§5) */

export interface AspectView {
  id: string;
  type: MediaType;
  name: string;
  position: number;
  archived: boolean;
  /** Items (any run) with a value for this aspect. */
  count: number;
}

export interface ItemAspectsView {
  runNumber: number;
  runs: number[];
  aspects: { id: string; name: string; value: number | null; archived: boolean }[];
  suggestion: number | null;
  suggestionText: string | null;
}

export type LocationKind = 'page' | 'chapter' | 'timestamp' | 'episode' | 'other';

export interface HighlightView {
  id: string;
  itemId: string;
  runNumber: number | null;
  text: string;
  locationKind: LocationKind | null;
  locationValue: string | null;
  note: string | null;
  favorite: boolean;
  spoiler: boolean;
  /** Spoiler-flagged and the item's Spoiler Shield is active: hide until revealed. */
  shielded: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HighlightListItem extends HighlightView {
  itemTitle: string;
  itemType: MediaType;
}

export interface HighlightInput {
  id: string | null;
  itemId: string;
  text: string;
  locationKind: LocationKind | null;
  locationValue: string | null;
  note: string | null;
  favorite: boolean;
  /** null = default (on for items that are not Completed). */
  spoiler: boolean | null;
}

export interface HighlightQuery {
  text: string;
  types: MediaType[];
  favoritesOnly: boolean;
  itemId: string | null;
  from: string | null;
  to: string | null;
  offset: number;
  limit: number;
}

export interface ExperienceOptionView {
  id: string;
  type: MediaType;
  kind: 'platform' | 'format';
  name: string;
  position: number;
  archived: boolean;
  builtinKey: string | null;
  count: number;
}

export interface ItemExperienceView {
  runNumber: number;
  platformId: string | null;
  formatId: string | null;
  venueNote: string | null;
  badges: string[];
}

export interface ResumeView extends ResumeProgress {
  summary: string;
  runtimeMinutes: number | null;
  setAt: string;
}

export interface GapView extends Gap {
  /** Item that owns the gap (series gaps point at the unfinished entry). */
  itemId: string;
  episodeIds: string[];
}

export interface ItemGapsView {
  gaps: GapView[];
  dismissed: { key: string; label: string }[];
  /** Episode data is missing or incomplete (nothing to compare). */
  noData: boolean;
}

/* ============================================================ airing (§6) */

export interface AiringEntryView {
  itemId: string;
  title: string;
  type: MediaType;
  thumbUrl: string | null;
  season: number;
  episode: number;
  /** Null when Spoiler Shield hides it (or the source has none). */
  episodeTitle: string | null;
  titleHidden: boolean;
  airsAtUtc: string;
  precision: 'datetime' | 'date';
  source: AiringSourceId;
  /** Other sources that report a different date. */
  alternatives: AiringSourceId[];
  watched: boolean;
  /** Local episode row (null when the item has no such episode yet). */
  episodeId: string | null;
  status: Status;
}

export interface AiringWeekView {
  entries: AiringEntryView[];
  lastUpdated: string | null;
  followed: number;
  sources: {
    id: AiringSourceId;
    name: string;
    usable: boolean;
    reason: string | null;
    attribution: string;
    url: string;
  }[];
}

export interface AiringRefreshResult {
  items: number;
  episodes: number;
  failures: { title: string; source: AiringSourceId; message: string }[];
  rateLimited: boolean;
}

/* ============================================================ tags (§7) */

export interface TagView extends TagRow {
  createdAt: string | null;
}

export interface TagOpResult {
  undoToken: string;
  itemsChanged: number;
  tags: TagView[];
}
