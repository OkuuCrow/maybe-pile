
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
  ('00000000-0000-4000-8000-00000000a101', 'movie', 'Story', 'story', 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a102', 'movie', 'Characters & acting', 'characters & acting', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a103', 'movie', 'Visuals', 'visuals', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a104', 'movie', 'Sound & music', 'sound & music', 3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a201', 'tv', 'Story', 'story', 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a202', 'tv', 'Characters & acting', 'characters & acting', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a203', 'tv', 'Visuals', 'visuals', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a204', 'tv', 'Sound & music', 'sound & music', 3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a301', 'anime', 'Story', 'story', 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a302', 'anime', 'Characters & acting', 'characters & acting', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a303', 'anime', 'Visuals', 'visuals', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a304', 'anime', 'Sound & music', 'sound & music', 3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a401', 'game', 'Gameplay', 'gameplay', 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a402', 'game', 'Story', 'story', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a403', 'game', 'Visuals & audio', 'visuals & audio', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a404', 'game', 'Performance & polish', 'performance & polish', 3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a501', 'book', 'Plot', 'plot', 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a502', 'book', 'Writing', 'writing', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a503', 'book', 'Characters', 'characters', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000a504', 'book', 'Pacing', 'pacing', 3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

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
  ('00000000-0000-4000-8000-00000000e001', 'game', 'platform', 'PC', 'pc', 0, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e002', 'game', 'platform', 'Steam Deck', 'steam deck', 1, 'steam-deck', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e003', 'game', 'platform', 'Switch', 'switch', 2, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e004', 'game', 'platform', 'PlayStation', 'playstation', 3, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e005', 'game', 'platform', 'Xbox', 'xbox', 4, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e006', 'game', 'platform', 'Mobile', 'mobile', 5, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e007', 'game', 'platform', 'Other', 'other', 6, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e008', 'movie', 'format', 'Cinema', 'cinema', 0, 'cinema', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e009', 'movie', 'format', 'Streaming', 'streaming', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e010', 'movie', 'format', 'Disc', 'disc', 2, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e011', 'movie', 'format', 'Broadcast', 'broadcast', 3, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e012', 'movie', 'format', 'Other', 'other', 4, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e013', 'tv', 'format', 'Cinema', 'cinema', 0, 'cinema', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e014', 'tv', 'format', 'Streaming', 'streaming', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e015', 'tv', 'format', 'Disc', 'disc', 2, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e016', 'tv', 'format', 'Broadcast', 'broadcast', 3, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e017', 'tv', 'format', 'Other', 'other', 4, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e018', 'anime', 'format', 'Cinema', 'cinema', 0, 'cinema', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e019', 'anime', 'format', 'Streaming (sub)', 'streaming (sub)', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e020', 'anime', 'format', 'Streaming (dub)', 'streaming (dub)', 2, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e021', 'anime', 'format', 'Disc', 'disc', 3, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e022', 'anime', 'format', 'Broadcast', 'broadcast', 4, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e023', 'anime', 'format', 'Other', 'other', 5, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e024', 'book', 'format', 'Print', 'print', 0, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e025', 'book', 'format', 'E-book', 'e-book', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e026', 'book', 'format', 'Audiobook', 'audiobook', 2, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e027', 'book', 'format', 'Library loan', 'library loan', 3, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('00000000-0000-4000-8000-00000000e028', 'book', 'format', 'Other', 'other', 4, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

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
UPDATE tags SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE created_at IS NULL;
CREATE INDEX idx_item_tags_added ON item_tags(tag_id, added_at);
