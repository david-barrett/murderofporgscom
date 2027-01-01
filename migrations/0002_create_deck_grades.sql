-- AI grades and coaching, so that an unchanged deck keeps its grade.
CREATE TABLE IF NOT EXISTS deck_grades (
  deck_key TEXT PRIMARY KEY,
  trace_id TEXT,
  reply TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
