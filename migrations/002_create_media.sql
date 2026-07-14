CREATE TYPE media_type AS ENUM ('IMAGE', 'VIDEO', 'CAROUSEL_ALBUM');

CREATE TABLE IF NOT EXISTS media (
    id                     SERIAL PRIMARY KEY,
    hashtag_id             INTEGER NOT NULL REFERENCES hashtags(id) ON DELETE CASCADE,

    -- Meta's media id. This, scoped per hashtag, is our dedup key: the same
    -- post can legitimately show up in both top_media and recent_media, and
    -- recurring syncs will re-fetch posts we already have. The UNIQUE
    -- constraint below lets us upsert instead of branching in app code.
    meta_media_id          TEXT NOT NULL,

    media_type             media_type NOT NULL,
    caption                TEXT,
    permalink              TEXT,

    -- Meta's CDN url for the raw asset. This is short-lived (expires), so we
    -- keep it only for reference/debugging/reprocessing, not as the URL we
    -- serve to clients.
    source_media_url       TEXT,

    -- Where the asset lives in OUR storage once downloaded, and the URL we
    -- actually serve. storage_key is the internal path/object key (useful if
    -- we ever move buckets); storage_url is what the read API returns.
    storage_key            TEXT,
    storage_url            TEXT,
    thumbnail_storage_url  TEXT,

    -- Point-in-time snapshot at ingestion. We intentionally do NOT try to
    -- keep these continuously fresh (that would need a much more frequent,
    -- expensive per-post refresh loop) -- see README for the tradeoff.
    like_count             INTEGER,
    comments_count         INTEGER,

    -- When the media was actually posted on Instagram (used for sorting).
    media_timestamp        TIMESTAMPTZ,

    -- Which endpoint(s) surfaced this media. A post can be true for both.
    seen_in_top            BOOLEAN NOT NULL DEFAULT false,
    seen_in_recent         BOOLEAN NOT NULL DEFAULT false,

    first_synced_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_synced_at         TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- pending -> downloaded | failed | skipped. Lets the asset-download step
    -- be retried independently of the metadata upsert, and lets us query
    -- for outstanding work cheaply.
    asset_status            TEXT NOT NULL DEFAULT 'pending',

    -- Full raw API payload for this item. Storing this means an unmodeled
    -- field we didn't think to promote to a column is never actually lost,
    -- and it gives us an audit trail / cheap migration path if the schema
    -- needs a new column later (backfill from raw_payload instead of
    -- re-hitting the Meta API).
    raw_payload             JSONB,

    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),

    UNIQUE (hashtag_id, meta_media_id)
);

-- Read API sorts newest-first per hashtag; this index makes that a cheap
-- index-ordered scan instead of a sort.
CREATE INDEX idx_media_hashtag_timestamp ON media (hashtag_id, media_timestamp DESC, id DESC);

-- Cheap lookup of assets still needing download/upload.
CREATE INDEX idx_media_asset_status ON media (asset_status) WHERE asset_status = 'pending';
