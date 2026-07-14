# Meta Hashtag Ingestion Pipeline

Tracks the `matcha` hashtag: pulls `top_media` and `recent_media` from Meta's
Graph API, stores metadata in Postgres, mirrors the media assets into our own
storage, de-duplicates records, and exposes one paginated read API.

## Running it

```bash
cp .env.example .env        # fill in META_ACCESS_TOKEN and META_IG_USER_ID
npm install
npm run migrate             # creates tables
npm run dev                 # starts the API, runs an initial top_media sync,
                             # and schedules recent_media every 3 hours
```

Trigger a sync manually without waiting for the schedule:

```bash
npm run sync:manual -- --type=top
npm run sync:manual -- --type=recent
```

Read the data:

```bash
curl "http://localhost:3000/api/hashtags/matcha/media?limit=10"
```

## Architecture

```
scheduler ──▶ hashtagService (resolve/cache Meta hashtag id)
   │
   ▼
ingestionService
   │  1. metaClient.fetchHashtagMedia() — paginates top_media/recent_media
   │     up to MAX_ITEMS_PER_SYNC, following Meta's `after` cursor
   │  2. upsertMedia() per item — INSERT ... ON CONFLICT, dedup by
   │     (hashtag_id, meta_media_id)
   │  3. processPendingAssets() — downloads each new asset from Meta's CDN
   │     and re-uploads it via the StorageDriver interface
   │  4. records the whole attempt in media_sync_runs
   ▼
Postgres (hashtags / media / media_sync_runs)
   ▲
   │
mediaRoutes — cursor-paginated GET /api/hashtags/:hashtag/media
```

Each piece is independently testable/swappable: `MetaClient` doesn't know
about Postgres, `StorageDriver` doesn't know about Meta, and the route layer
only knows how to query `media`.

## Schema decisions

**`hashtags`** exists as its own table (rather than hardcoding `matcha`
somewhere) purely so the system isn't a single-hashtag special case — adding
a second tracked hashtag is a row insert, not a migration. It caches Meta's
`meta_hashtag_id` so we only call the (more rate-limited) `ig_hashtag_search`
endpoint once per hashtag.

**`media`** — what I kept and why:

- `meta_media_id` + a `UNIQUE (hashtag_id, meta_media_id)` constraint is the
  dedup mechanism. A post can legitimately appear in both `top_media` and
  `recent_media`, and every `recent_media` sync will re-see recently-seen
  posts. Rather than doing a "does this exist?" check in application code
  (race-prone under concurrent syncs), the constraint lets `upsertMedia` be a
  single atomic `INSERT ... ON CONFLICT DO UPDATE`.
- `seen_in_top` / `seen_in_recent` booleans (rather than a single "source"
  enum) because a post's provenance isn't exclusive — it's useful for the
  read API's `?source=` filter, and for understanding whether a post is
  Meta's "top" pick vs. just newly posted.
- `source_media_url` (Meta's CDN URL) is kept only for reference/debugging,
  **not** as what we serve — Meta's media URLs are short-lived signed URLs
  that expire, so it's `storage_url` (our own copy) that the read API
  actually returns.
- `like_count` / `comments_count` are stored as a **point-in-time snapshot**
  at ingestion, not kept continuously in sync. Doing that properly would mean
  a much more frequent per-post refresh loop, which is a different (and much
  chattier, rate-limit-sensitive) problem from "ingest new media." Out of
  scope here — noted so it's a deliberate omission, not an oversight.
- `raw_payload jsonb` stores the full API response per item. This means a
  field we didn't think to promote to a column is never actually lost, and
  gives a cheap backfill path (re-derive a new column from history) instead
  of needing to re-hit Meta's API if the schema grows later.
- `asset_status` (`pending` / `downloaded` / `failed`) decouples the
  metadata upsert from the asset download. A slow or failed download never
  blocks the sync from recording the post, and retrying failed downloads is
  just "re-run `processPendingAssets` against rows in that state" — which
  also makes it easy to later pull asset downloading into its own queue/
  worker without touching the ingestion logic.

What I deliberately **left out**: owner/username (Meta's hashtag media edges
don't reliably return the author for non-owned content under standard
permissions), engagement history over time, and comments themselves — all
would need their own tables and a materially different ingestion strategy.

**`media_sync_runs`** — one row per sync attempt (type, status, counts,
error, timing). This is what makes the pipeline observable rather than a
black box: you can see a scheduled `recent_media` sync failed, when, and why,
without grepping logs. It's also a natural place to add resumability later
(e.g. persisting the last successful cursor) if syncs need to survive a
mid-pagination crash.

## Pagination — two different problems

**Fetching from Meta** (`metaClient.fetchHashtagMedia`): loops on the
`paging.cursors.after` token from Meta's response until either there's no
next page or `MAX_ITEMS_PER_SYNC` (default 500, per the spec) is reached,
capping the per-page `limit` to whatever's left. Fully encapsulated — the
ingestion service just calls it and gets an array back.

**Serving our own API** (`GET /api/hashtags/:hashtag/media`): cursor/keyset
pagination, not `OFFSET/LIMIT`. With a background job continuously inserting
rows, an offset-based "page 2" can shift under a client mid-scroll and skip
or repeat rows; keyset pagination (`WHERE (media_timestamp, id) < (last_ts,
last_id)`) doesn't have that failure mode and stays index-backed as the table
grows, rather than degrading into a full sort at high offsets. The cursor is
opaque (base64 of `{t, id}`) so the encoding can change later without
breaking the API contract.

## Scheduling

- `top_media` runs once at process startup, not on a recurring schedule.
  It's Meta's curated "best of" for the hashtag, which churns far more slowly
  than new posts — polling it every few hours would mostly re-confirm the
  same top posts. (It can be re-triggered manually via `npm run sync:manual
  -- --type=top`.)
- `recent_media` runs every 3 hours via `node-cron`, per the spec, since new
  `#matcha` posts appear continuously.
- A failed scheduled sync is logged and recorded in `media_sync_runs`, but
  doesn't crash the process — the next scheduled run (or a manual trigger)
  will simply retry.

## What's deliberately out of scope

This is a take-home, not a production system, so a few things are simplified
on purpose:

- **Storage**: only a local-disk `StorageDriver` is implemented. It's behind
  an interface specifically so an `S3StorageDriver` (streaming upload via
  `@aws-sdk/client-s3` instead of buffering into memory) is a pure addition,
  not a refactor.
- **Rate limiting / backoff**: Meta's Graph API is rate-limited per app/user;
  a production version would need exponential backoff and respecting
  `X-Business-Use-Case-Usage` headers. Not implemented here.
- **Concurrency/locking**: if a sync overruns 3 hours, nothing currently
  prevents the next scheduled run from starting concurrently. A production
  version would take an advisory lock or check for a `running` row in
  `media_sync_runs` before starting.
- **Asset downloads are sequential** inside `processPendingAssets`, not
  parallelized/queued. Fine at hundreds of items per sync; would want a
  proper job queue (e.g. BullMQ) at higher volume so it doesn't block the
  sync run for the duration of every download.
- **Tests**: none included given the time box — the service layer (`metaClient`,
  storage, ingestion) is written as small, dependency-injectable functions
  specifically so it's straightforward to unit test with mocked HTTP/DB.
