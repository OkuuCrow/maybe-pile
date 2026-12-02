/**
 * v8 — Polish Pack (2.3.0). Additive only (no table rebuilds; foreign keys stay ON).
 *
 *  - items.favorited_at                 §3.2 favorites (timestamp; NULL = not a favorite)
 *  - drop_reasons                       §3.6 editable reason list (archived, never hard-deleted,
 *                                       so items keep their reason text)
 *  - item_drop_reasons, item_drop_notes §3.6 reasons chosen for a dropped item (+ one-line note)
 *  - waiting_flags                      §3.7 "waiting for more" (status never changes) with the
 *                                       content snapshot used to detect new content on refresh
 *  - theme rows: v1 tokens (radius/density presets) → v2 (`preferred` suggestion), schema_version 2
 *  - settings.interface: density 'comfortable' → 'normal'; an active custom theme that was
 *    'compact' keeps Compact; upgraders get a one-time note about the flatter look.
 */
const DATE = `GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`;

export const migration0008 = {
  version: 8,
  name: 'polish_pack',
  sql: `
ALTER TABLE items ADD COLUMN favorited_at TEXT;
CREATE INDEX idx_items_favorited ON items(favorited_at) WHERE favorited_at IS NOT NULL;

CREATE TABLE drop_reasons (
  id TEXT PRIMARY KEY,
  key TEXT CHECK (key IS NULL OR key IN ('too-long', 'lost-interest', 'didnt-run-well', 'not-for-me', 'other')),
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 40),
  label_key TEXT NOT NULL,
  position INTEGER NOT NULL,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_drop_reasons_label ON drop_reasons(label_key) WHERE archived_at IS NULL;
INSERT INTO drop_reasons (id, key, label, label_key, position, created_at, updated_at) VALUES
  ('00000000-0000-4000-8000-000000000d01', 'too-long', 'Too long', 'too long', 0, strftime('%Y-%m-%dT%H:%M:%fZ'), strftime('%Y-%m-%dT%H:%M:%fZ')),
  ('00000000-0000-4000-8000-000000000d02', 'lost-interest', 'Lost interest', 'lost interest', 1, strftime('%Y-%m-%dT%H:%M:%fZ'), strftime('%Y-%m-%dT%H:%M:%fZ')),
  ('00000000-0000-4000-8000-000000000d03', 'didnt-run-well', 'Didn''t run well', 'didn''t run well', 2, strftime('%Y-%m-%dT%H:%M:%fZ'), strftime('%Y-%m-%dT%H:%M:%fZ')),
  ('00000000-0000-4000-8000-000000000d04', 'not-for-me', 'Not for me', 'not for me', 3, strftime('%Y-%m-%dT%H:%M:%fZ'), strftime('%Y-%m-%dT%H:%M:%fZ')),
  ('00000000-0000-4000-8000-000000000d05', 'other', 'Other', 'other', 4, strftime('%Y-%m-%dT%H:%M:%fZ'), strftime('%Y-%m-%dT%H:%M:%fZ'));

CREATE TABLE item_drop_reasons (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  reason_id TEXT NOT NULL REFERENCES drop_reasons(id),
  set_at TEXT NOT NULL,
  PRIMARY KEY (item_id, reason_id)
);
CREATE INDEX idx_item_drop_reasons_reason ON item_drop_reasons(reason_id);

CREATE TABLE item_drop_notes (
  item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  note TEXT NOT NULL CHECK (length(note) BETWEEN 1 AND 140),
  set_at TEXT NOT NULL
);

CREATE TABLE waiting_flags (
  item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('season', 'sequel', 'next_book', 'dlc', 'other')),
  expected_date TEXT CHECK (expected_date IS NULL OR expected_date ${DATE}),
  baseline TEXT NOT NULL CHECK (json_valid(baseline) AND length(baseline) <= 400),
  new_content_at TEXT,
  new_content_summary TEXT CHECK (new_content_summary IS NULL OR length(new_content_summary) <= 200),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_waiting_new ON waiting_flags(new_content_at) WHERE new_content_at IS NOT NULL;

UPDATE settings SET value = json_set(value, '$.density',
    CASE json_extract(value, '$.density') WHEN 'spacious' THEN 'spacious' WHEN 'compact' THEN 'compact' ELSE 'normal' END)
  WHERE key = 'interface' AND json_valid(value);
UPDATE settings SET value = json_set(value, '$.density', 'compact')
  WHERE key = 'interface' AND json_valid(value) AND json_extract(value, '$.density') = 'normal'
    AND EXISTS (SELECT 1 FROM themes t JOIN settings a ON a.key = 'activeThemeId'
                WHERE json_valid(a.value) AND json_extract(a.value, '$') = t.id AND json_valid(t.tokens)
                  AND json_extract(t.tokens, '$.density') = 'compact');
INSERT INTO settings (key, value)
  SELECT 'interface', '{"density":"compact","appearanceNoteDismissed":false}'
  WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key = 'interface')
    AND EXISTS (SELECT 1 FROM themes t JOIN settings a ON a.key = 'activeThemeId'
                WHERE json_valid(a.value) AND json_extract(a.value, '$') = t.id AND json_valid(t.tokens)
                  AND json_extract(t.tokens, '$.density') = 'compact');
UPDATE settings SET value = json_set(value, '$.appearanceNoteDismissed', json('false'))
  WHERE key = 'interface' AND json_valid(value);

UPDATE themes SET
  tokens = json_remove(
    json_set(tokens, '$.preferred', json_object(
      'cornerStyle', CASE json_extract(tokens, '$.radius') WHEN 'none' THEN 'square' WHEN 'large' THEN 'round' ELSE 'slight' END,
      'density', CASE json_extract(tokens, '$.density') WHEN 'compact' THEN 'compact' ELSE 'normal' END)),
    '$.radius', '$.density'),
  schema_version = 2
WHERE json_valid(tokens) AND json_type(tokens, '$.radius') IS NOT NULL;
`,
} as const;
