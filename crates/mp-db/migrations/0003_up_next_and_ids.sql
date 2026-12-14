
ALTER TABLE items ADD COLUMN up_next_position INTEGER
  CHECK (up_next_position IS NULL OR up_next_position >= 0);
CREATE INDEX idx_items_up_next ON items(up_next_position) WHERE up_next_position IS NOT NULL;

CREATE TABLE external_ids_v3 (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('tmdb','imdb','tvmaze','openlibrary','isbn10','isbn13','igdb','steam','xbox','playstation','wikidata','anilist','mal')),
  value TEXT NOT NULL CHECK (length(value) BETWEEN 1 AND 300),
  PRIMARY KEY (item_id, kind)
);
INSERT INTO external_ids_v3 (item_id, kind, value) SELECT item_id, kind, value FROM external_ids;
DROP TABLE external_ids;
ALTER TABLE external_ids_v3 RENAME TO external_ids;
CREATE INDEX idx_external_ids_lookup ON external_ids(kind, value);
