/**
 * v9 — Expansion Pack 3 (2.4.0): richer tracking, airing schedule, tag manager.
 * One consolidated migration. Foreign keys stay ON: the only rebuilt table is
 * `progress_events`, which no other table references.
 *
 *  - rating_aspects, item_aspect_ratings     §1 sub-ratings (seeded default aspects per type)
 *  - highlights (+ highlights_fts, triggers) §2 quotes & highlights
 *  - experience_options, run_experiences     §3 "How I experienced it" (seeded option lists)
 *  - progress_events: kind 'position'        §4 movie resume point (value = seconds; NULL = cleared)
 *  - dismissed_gaps                          §5 gaps finder (gaps themselves are computed)
 *  - airing_episodes                         §6 airing schedule cache (regenerable)
 *  - item_tags.added_at, tags.created_at     §7 autocomplete recency + "first-created" display case
 *
 * Sub-ratings, highlights and experiences attach to a run. Every item has at least one run
 * since v5, so `run_id` is always set by the app; it stays nullable to match the documented
 * cross-platform schema (a port without runs stores NULL). Uniqueness uses COALESCE so a NULL
 * run still means "one row per item".
 */
const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

/** Fixed ids so the Android port and tests can refer to the seeded rows. */
const ASPECTS: [string, string, string, number][] = [
  ['a101', 'movie', 'Story', 0],
  ['a102', 'movie', 'Characters & acting', 1],
  ['a103', 'movie', 'Visuals', 2],
  ['a104', 'movie', 'Sound & music', 3],
  ['a201', 'tv', 'Story', 0],
  ['a202', 'tv', 'Characters & acting', 1],
  ['a203', 'tv', 'Visuals', 2],
  ['a204', 'tv', 'Sound & music', 3],
  ['a301', 'anime', 'Story', 0],
  ['a302', 'anime', 'Characters & acting', 1],
  ['a303', 'anime', 'Visuals', 2],
  ['a304', 'anime', 'Sound & music', 3],
  ['a401', 'game', 'Gameplay', 0],
  ['a402', 'game', 'Story', 1],
  ['a403', 'game', 'Visuals & audio', 2],
  ['a404', 'game', 'Performance & polish', 3],
  ['a501', 'book', 'Plot', 0],
  ['a502', 'book', 'Writing', 1],
  ['a503', 'book', 'Characters', 2],
  ['a504', 'book', 'Pacing', 3],
];

const PLATFORMS = ['PC', 'Steam Deck', 'Switch', 'PlayStation', 'Xbox', 'Mobile', 'Other'];
const SCREEN_FORMATS = ['Cinema', 'Streaming', 'Disc', 'Broadcast', 'Other'];
const ANIME_FORMATS = ['Cinema', 'Streaming (sub)', 'Streaming (dub)', 'Disc', 'Broadcast', 'Other'];
const BOOK_FORMATS = ['Print', 'E-book', 'Audiobook', 'Library loan', 'Other'];

const key = (s: string) => s.toLowerCase().replace(/'/g, "''");
const q = (s: string) => s.replace(/'/g, "''");
const id = (suffix: string) => `00000000-0000-4000-8000-00000000${suffix}`;

function optionRows(): string {
  const rows: string[] = [];
  let n = 0;
  const add = (type: string, kind: string, names: string[], builtin: (name: string) => string | null) => {
    names.forEach((name, i) => {
      n += 1;
      const b = builtin(name);
      rows.push(
        `('${id(`e${String(n).padStart(3, '0')}`)}', '${type}', '${kind}', '${q(name)}', '${key(name)}', ${i}, ${b ? `'${b}'` : 'NULL'}, ${NOW})`,
      );
    });
  };
  const builtinFor = (name: string) =>
    name === 'Cinema' ? 'cinema' : name === 'Steam Deck' ? 'steam-deck' : null;
  add('game', 'platform', PLATFORMS, builtinFor);
  add('movie', 'format', SCREEN_FORMATS, builtinFor);
  add('tv', 'format', SCREEN_FORMATS, builtinFor);
  add('anime', 'format', ANIME_FORMATS, builtinFor);
  add('book', 'format', BOOK_FORMATS, builtinFor);
  return rows.join(',\n  ');
}

export const migration0009 = {
  version: 9,
  name: 'tracking_pack',
  sql: `
/* ---------- §1 sub-ratings ---------- */
CREATE TABLE rating_aspects (
  id TEXT PRIMARY KEY,
  media_type TEXT NOT NULL CHECK (media_type IN ('movie', 'tv', 'game', 'book', 'anime')),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  name_key TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_rating_aspects_name ON rating_aspects(media_type, name_key) WHERE archived_at IS NULL;
CREATE INDEX idx_rating_aspects_type ON rating_aspects(media_type, position);
INSERT INTO rating_aspects (id, media_type, name, name_key, position, created_at, updated_at) VALUES
  ${ASPECTS.map(([s, t, n, p]) => `('${id(s)}', '${t}', '${q(n)}', '${key(n)}', ${p}, ${NOW}, ${NOW})`).join(',\n  ')};

CREATE TABLE item_aspect_ratings (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  run_id TEXT REFERENCES item_runs(id) ON DELETE CASCADE,
  aspect_id TEXT NOT NULL REFERENCES rating_aspects(id) ON DELETE CASCADE,
  value INTEGER NOT NULL CHECK (value BETWEEN 1 AND 10),
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_item_aspect_ratings_key ON item_aspect_ratings(item_id, COALESCE(run_id, ''), aspect_id);
CREATE INDEX idx_item_aspect_ratings_aspect ON item_aspect_ratings(aspect_id, value);

/* ---------- §2 quotes & highlights ---------- */
CREATE TABLE highlights (
  rid INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  run_id TEXT REFERENCES item_runs(id) ON DELETE SET NULL,
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 2000),
  location_kind TEXT CHECK (location_kind IS NULL OR location_kind IN ('page', 'chapter', 'timestamp', 'episode', 'other')),
  location_value TEXT CHECK (location_value IS NULL OR length(location_value) BETWEEN 1 AND 80),
  note TEXT CHECK (note IS NULL OR length(note) BETWEEN 1 AND 2000),
  favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
  spoiler INTEGER NOT NULL DEFAULT 0 CHECK (spoiler IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((location_kind IS NULL) = (location_value IS NULL))
);
CREATE INDEX idx_highlights_item ON highlights(item_id, created_at);
CREATE INDEX idx_highlights_created ON highlights(created_at);
CREATE INDEX idx_highlights_favorite ON highlights(favorite) WHERE favorite = 1;
CREATE VIRTUAL TABLE highlights_fts USING fts5(text, note, tokenize = 'unicode61 remove_diacritics 2');
CREATE TRIGGER highlights_fts_ai AFTER INSERT ON highlights BEGIN
  INSERT INTO highlights_fts (rowid, text, note) VALUES (new.rid, new.text, COALESCE(new.note, ''));
END;
CREATE TRIGGER highlights_fts_ad AFTER DELETE ON highlights BEGIN
  DELETE FROM highlights_fts WHERE rowid = old.rid;
END;
CREATE TRIGGER highlights_fts_au AFTER UPDATE OF text, note ON highlights BEGIN
  DELETE FROM highlights_fts WHERE rowid = old.rid;
  INSERT INTO highlights_fts (rowid, text, note) VALUES (new.rid, new.text, COALESCE(new.note, ''));
END;

/* ---------- §3 how I experienced it ---------- */
CREATE TABLE experience_options (
  id TEXT PRIMARY KEY,
  media_type TEXT NOT NULL CHECK (media_type IN ('movie', 'tv', 'game', 'book', 'anime')),
  kind TEXT NOT NULL CHECK (kind IN ('platform', 'format')),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  name_key TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  builtin_key TEXT CHECK (builtin_key IS NULL OR builtin_key IN ('cinema', 'steam-deck')),
  archived_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_experience_options_name ON experience_options(media_type, kind, name_key) WHERE archived_at IS NULL;
INSERT INTO experience_options (id, media_type, kind, name, name_key, position, builtin_key, created_at) VALUES
  ${optionRows()};

CREATE TABLE run_experiences (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  run_id TEXT REFERENCES item_runs(id) ON DELETE CASCADE,
  platform_id TEXT REFERENCES experience_options(id) ON DELETE SET NULL,
  format_id TEXT REFERENCES experience_options(id) ON DELETE SET NULL,
  venue_note TEXT CHECK (venue_note IS NULL OR length(venue_note) BETWEEN 1 AND 120),
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_run_experiences_key ON run_experiences(item_id, COALESCE(run_id, ''));
CREATE INDEX idx_run_experiences_platform ON run_experiences(platform_id);
CREATE INDEX idx_run_experiences_format ON run_experiences(format_id);

/* ---------- §4 movie resume point: progress kind 'position' ---------- */
CREATE TABLE progress_events_v9 (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('percent','hours','milestone','text','pages','audio','episode','season','position')),
  value REAL,
  text_value TEXT,
  total_at_time INTEGER,
  milestone_id TEXT REFERENCES game_milestones(id) ON DELETE SET NULL,
  milestone_title TEXT,
  episode_id TEXT REFERENCES episodes(id) ON DELETE SET NULL,
  episode_label TEXT,
  watched INTEGER CHECK (watched IS NULL OR watched IN (0, 1)),
  scheme TEXT CHECK (scheme IS NULL OR scheme IN ('percent', 'hours', 'milestones', 'text')),
  pass INTEGER NOT NULL DEFAULT 1 CHECK (pass >= 1),
  occurred_at TEXT,
  recorded_at TEXT NOT NULL,
  note TEXT,
  deleted_at TEXT,
  CHECK (kind NOT IN ('percent') OR (value BETWEEN 0 AND 100)),
  CHECK (kind <> 'position' OR value IS NULL OR (value >= 0 AND value <= 86400))
);
INSERT INTO progress_events_v9 SELECT id, item_id, seq, kind, value, text_value, total_at_time, milestone_id,
  milestone_title, episode_id, episode_label, watched, scheme, pass, occurred_at, recorded_at, note, deleted_at
  FROM progress_events;
DROP TABLE progress_events;
ALTER TABLE progress_events_v9 RENAME TO progress_events;
CREATE INDEX idx_progress_item ON progress_events(item_id, deleted_at);
CREATE INDEX idx_progress_recorded ON progress_events(recorded_at);
CREATE INDEX idx_progress_position ON progress_events(item_id, pass) WHERE kind = 'position';

/* ---------- §5 gaps finder ---------- */
CREATE TABLE dismissed_gaps (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  run_id TEXT REFERENCES item_runs(id) ON DELETE CASCADE,
  gap_key TEXT NOT NULL CHECK (length(gap_key) BETWEEN 1 AND 80),
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_dismissed_gaps_key ON dismissed_gaps(item_id, COALESCE(run_id, ''), gap_key);

/* ---------- §6 airing schedule cache ---------- */
CREATE TABLE airing_episodes (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  season INTEGER NOT NULL CHECK (season >= 0),
  episode INTEGER NOT NULL CHECK (episode >= 0),
  episode_title TEXT CHECK (episode_title IS NULL OR length(episode_title) <= 300),
  airs_at_utc TEXT NOT NULL CHECK (length(airs_at_utc) BETWEEN 10 AND 30),
  precision TEXT NOT NULL CHECK (precision IN ('datetime', 'date')),
  source TEXT NOT NULL CHECK (source IN ('tvmaze', 'anilist', 'tmdb')),
  fetched_at TEXT NOT NULL,
  UNIQUE (item_id, season, episode, source)
);
CREATE INDEX idx_airing_when ON airing_episodes(airs_at_utc);

/* ---------- §7 tag manager ---------- */
ALTER TABLE item_tags ADD COLUMN added_at TEXT;
ALTER TABLE tags ADD COLUMN created_at TEXT;
UPDATE tags SET created_at = ${NOW} WHERE created_at IS NULL;
CREATE INDEX idx_item_tags_added ON item_tags(tag_id, added_at);
`,
} as const;
