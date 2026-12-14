
CREATE TABLE notification_log (
  id INTEGER PRIMARY KEY,
  library_id TEXT NOT NULL,
  category TEXT NOT NULL,
  dedupe_key TEXT NOT NULL CHECK (length(dedupe_key) <= 300),
  parent_key TEXT,
  item_id TEXT,
  kind TEXT NOT NULL DEFAULT 'single' CHECK (kind IN ('single', 'digest', 'member', 'record')),
  planned_for TEXT NOT NULL,
  claimed_at TEXT NOT NULL,
  delivered_at TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('claimed', 'delivered', 'coalesced', 'failed', 'unsupported', 'quiet_dropped', 'capped', 'missed')),
  reason TEXT CHECK (reason IS NULL OR length(reason) <= 200),
  attempts INTEGER NOT NULL DEFAULT 1,
  next_retry_at TEXT,
  delivery_mode TEXT,
  adapter TEXT,
  clicked_at TEXT,
  action TEXT,
  UNIQUE (library_id, dedupe_key)
);
CREATE INDEX idx_nlog_delivered ON notification_log(library_id, outcome, delivered_at);
CREATE INDEX idx_nlog_item ON notification_log(library_id, category, item_id, delivered_at);
CREATE TABLE snoozes (
  library_id TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('item', 'category', 'reminder', 'global')),
  target TEXT NOT NULL,
  until TEXT NOT NULL,
  PRIMARY KEY (library_id, scope, target)
);
CREATE TABLE mutes (
  library_id TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('item', 'category', 'reminder')),
  target TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (library_id, scope, target)
);
CREATE TABLE helper_lease (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  holder TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
