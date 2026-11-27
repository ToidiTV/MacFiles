CREATE TABLE IF NOT EXISTS release_counts (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  source TEXT NOT NULL,
  version TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, event, source, version)
) WITHOUT ROWID;
