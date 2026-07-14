import { pool } from '../db';
import { MetaClient } from './metaClient';
import { createStorageDriver } from './storage';
import { config } from '../config';
import { HashtagRow, MetaMediaItem, SyncType } from '../types';

const metaClient = new MetaClient();
const storage = createStorageDriver();

async function startSyncRun(hashtagId: number, syncType: SyncType): Promise<number> {
  const res = await pool.query(
    `INSERT INTO media_sync_runs (hashtag_id, sync_type, status) VALUES ($1, $2, 'running') RETURNING id`,
    [hashtagId, syncType]
  );
  return res.rows[0].id as number;
}

async function finishSyncRun(
  runId: number,
  status: 'succeeded' | 'failed',
  stats: { itemsFetched: number; itemsCreated: number; itemsUpdated: number },
  errorMessage?: string
) {
  await pool.query(
    `UPDATE media_sync_runs
     SET status = $2, items_fetched = $3, items_created = $4, items_updated = $5,
         error_message = $6, finished_at = now()
     WHERE id = $1`,
    [runId, status, stats.itemsFetched, stats.itemsCreated, stats.itemsUpdated, errorMessage ?? null]
  );
}

/**
 * Inserts or updates a media row. Deduplication is enforced at the database
 * level by the UNIQUE (hashtag_id, meta_media_id) constraint: the same post
 * can appear in both top_media and recent_media, or be re-fetched by a later
 * sync, and in both cases we want ONE row updated in place rather than a
 * duplicate. `xmax = 0` is the standard Postgres trick to tell whether the
 * RETURNING row came from the INSERT or the ON CONFLICT UPDATE branch, which
 * lets us report created vs. updated counts without a second query.
 */
async function upsertMedia(
  hashtagId: number,
  item: MetaMediaItem,
  syncType: SyncType
): Promise<{ id: number; inserted: boolean }> {
  const seenInTop = syncType === 'top';
  const seenInRecent = syncType === 'recent';

  const res = await pool.query(
    `INSERT INTO media (
        hashtag_id, meta_media_id, media_type, caption, permalink,
        source_media_url, like_count, comments_count, media_timestamp,
        seen_in_top, seen_in_recent, raw_payload
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (hashtag_id, meta_media_id) DO UPDATE SET
        caption = EXCLUDED.caption,
        like_count = EXCLUDED.like_count,
        comments_count = EXCLUDED.comments_count,
        seen_in_top = media.seen_in_top OR EXCLUDED.seen_in_top,
        seen_in_recent = media.seen_in_recent OR EXCLUDED.seen_in_recent,
        last_synced_at = now(),
        raw_payload = EXCLUDED.raw_payload,
        updated_at = now()
     RETURNING id, (xmax = 0) AS inserted`,
    [
      hashtagId,
      item.id,
      item.media_type,
      item.caption ?? null,
      item.permalink ?? null,
      item.media_url ?? null,
      item.like_count ?? null,
      item.comments_count ?? null,
      item.timestamp ?? null,
      seenInTop,
      seenInRecent,
      JSON.stringify(item),
    ]
  );

  return { id: res.rows[0].id as number, inserted: res.rows[0].inserted as boolean };
}

/**
 * Downloads and re-uploads the asset for any media row that still needs it.
 * Kept as a separate pass (rather than inline in the fetch loop) so that:
 *  - a slow/failed download never blocks or fails the metadata upsert
 *  - retries are trivial: just re-run this against rows with asset_status='pending'/'failed'
 *  - it can later be pulled out into its own worker/queue without touching the sync logic
 */
async function processPendingAssets(hashtagId: number): Promise<void> {
  const pending = await pool.query(
    `SELECT id, meta_media_id, media_type, source_media_url
     FROM media
     WHERE hashtag_id = $1 AND asset_status = 'pending' AND source_media_url IS NOT NULL`,
    [hashtagId]
  );

  for (const row of pending.rows) {
    try {
      const ext = row.media_type === 'VIDEO' ? 'mp4' : 'jpg';
      const key = `hashtags/${hashtagId}/${row.meta_media_id}.${ext}`;
      const uploaded = await storage.uploadFromUrl(row.source_media_url, key);

      await pool.query(
        `UPDATE media
         SET storage_key = $2, storage_url = $3, asset_status = 'downloaded', updated_at = now()
         WHERE id = $1`,
        [row.id, uploaded.key, uploaded.url]
      );
    } catch (err) {
      console.error(`Failed to download/upload asset for media ${row.meta_media_id}`, err);
      await pool.query(`UPDATE media SET asset_status = 'failed', updated_at = now() WHERE id = $1`, [
        row.id,
      ]);
    }
  }
}

/**
 * Runs one full ingestion sync (top or recent) for a hashtag: paginate
 * through Meta, upsert every item, then backfill any asset downloads still
 * outstanding. Every run is recorded in media_sync_runs regardless of
 * outcome, so failures are visible rather than silently swallowed.
 */
export async function runIngestionSync(hashtag: HashtagRow, syncType: SyncType): Promise<void> {
  if (!hashtag.meta_hashtag_id) {
    throw new Error(`Hashtag "${hashtag.name}" has no resolved meta_hashtag_id`);
  }

  const runId = await startSyncRun(hashtag.id, syncType);
  let itemsFetched = 0;
  let itemsCreated = 0;
  let itemsUpdated = 0;

  try {
    const items = await metaClient.fetchHashtagMedia(
      hashtag.meta_hashtag_id,
      syncType,
      config.ingestion.maxItemsPerSync,
      config.ingestion.pageSize
    );
    itemsFetched = items.length;

    for (const item of items) {
      const { inserted } = await upsertMedia(hashtag.id, item, syncType);
      if (inserted) itemsCreated += 1;
      else itemsUpdated += 1;
    }

    await processPendingAssets(hashtag.id);

    await finishSyncRun(runId, 'succeeded', { itemsFetched, itemsCreated, itemsUpdated });
    console.log(
      `[sync] hashtag=${hashtag.name} type=${syncType} fetched=${itemsFetched} created=${itemsCreated} updated=${itemsUpdated}`
    );
  } catch (err: any) {
    await finishSyncRun(runId, 'failed', { itemsFetched, itemsCreated, itemsUpdated }, err.message);
    throw err;
  }
}
