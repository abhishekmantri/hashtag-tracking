-- Hashtags we actively track. Kept as its own table (rather than a hardcoded
-- constant) so the system can track more than one hashtag in the future
-- without a schema change.
CREATE TABLE IF NOT EXISTS hashtags (
    id              SERIAL PRIMARY KEY,
    name            TEXT NOT NULL UNIQUE,
    -- Meta's internal id for the hashtag (from /ig_hashtag_search). Required
    -- to call top_media/recent_media. Resolved lazily and cached here so we
    -- only pay for the hashtag_search call once per hashtag.
    meta_hashtag_id TEXT UNIQUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
