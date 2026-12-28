/**
 * Database changes, in order. The file remembers how many it has applied. To change the database,
 * add a new entry; never edit one that has shipped.
 */
export const MIGRATIONS = [`
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);            -- JSON values
CREATE TABLE watched_channels (channel_id TEXT PRIMARY KEY);
CREATE TABLE terms (
  kind  TEXT NOT NULL CHECK (kind IN ('harmful','safe_phrase','good_site')),
  value TEXT NOT NULL,
  level TEXT CHECK (level IN ('low','medium','high')),
  PRIMARY KEY (kind, value),
  CHECK ((kind = 'harmful') = (level IS NOT NULL))
);
CREATE TABLE alerts (
  id               INTEGER PRIMARY KEY,
  author_id        TEXT NOT NULL,
  author_name      TEXT,                      -- NULL once expired
  content          TEXT,                      -- NULL once expired
  joined_at        INTEGER,                   -- when the member joined, if known
  fingerprint      TEXT NOT NULL,             -- SHA-256 of the cleaned message
  level            TEXT NOT NULL CHECK (level IN ('low','medium','high')),
  score            INTEGER NOT NULL,
  reasons          TEXT NOT NULL,             -- JSON [{rule, points}] or [{rule, level}]
  edited           INTEGER NOT NULL DEFAULT 0,
  flagged_by       TEXT,                      -- set when staff flagged it by hand
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','claimed','deleted')),
  claimed_by       TEXT,
  deleted_by       TEXT,
  deleted_at       INTEGER,
  warning          TEXT CHECK (warning IN ('pending','sent','failed','unconfirmed')),
  staff_channel_id TEXT,                      -- NULL for low alerts, which have no post
  staff_message_id TEXT,
  dirty            INTEGER NOT NULL DEFAULT 1, -- the staff post needs creating or updating
  pinged_level     TEXT,                      -- highest level staff were told about
  telegram         TEXT CHECK (telegram IN ('pending','sent','failed')),
  telegram_tries   INTEGER NOT NULL DEFAULT 0,
  telegram_next_at INTEGER,
  high_since       INTEGER,                   -- when it became high; starts the 10 minutes
  escalated_at     INTEGER,
  created_at       INTEGER NOT NULL,          -- Unix ms
  last_copy_at     INTEGER NOT NULL,
  CHECK ((status = 'deleted') = (deleted_by IS NOT NULL)),
  CHECK (status <> 'claimed' OR claimed_by IS NOT NULL)
);
CREATE INDEX alerts_by_author ON alerts (author_id, fingerprint, last_copy_at);
CREATE INDEX alerts_by_status ON alerts (status, level, created_at);
CREATE TABLE alert_messages (
  message_id TEXT PRIMARY KEY,
  alert_id   INTEGER NOT NULL REFERENCES alerts(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL,
  posted_at  INTEGER NOT NULL,
  removed_at INTEGER
);
CREATE INDEX messages_by_alert ON alert_messages (alert_id);
`, `
-- escalated_at is when nobody had taken the alert in time. This is when the ping about it got through.
ALTER TABLE alerts ADD COLUMN backup_pinged_at INTEGER;
`];
