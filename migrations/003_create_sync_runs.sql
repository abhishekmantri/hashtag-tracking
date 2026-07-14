CREATE TYPE sync_type AS ENUM ('top', 'recent');
CREATE TYPE sync_status AS ENUM ('running', 'succeeded', 'failed');

-- One row per ingestion attempt. This is what makes the pipeline debuggable
-- and observable: how long did a sync take, how many items did it see vs.
-- actually create, did it fail and why. Also gives us a natural place to
-- add resumability (e.g. persisting the last cursor) later.
CREATE TABLE IF NOT EXISTS media_sync_runs (
    id             SERIAL PRIMARY KEY,
    hashtag_id     INTEGER NOT NULL REFERENCES hashtags(id) ON DELETE CASCADE,
    sync_type      sync_type NOT NULL,
    status         sync_status NOT NULL DEFAULT 'running',
    items_fetched  INTEGER NOT NULL DEFAULT 0,
    items_created  INTEGER NOT NULL DEFAULT 0,
    items_updated  INTEGER NOT NULL DEFAULT 0,
    error_message  TEXT,
    started_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at    TIMESTAMPTZ
);

CREATE INDEX idx_sync_runs_hashtag_type ON media_sync_runs (hashtag_id, sync_type, started_at DESC);
