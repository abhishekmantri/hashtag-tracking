import { pool } from '../db';
import { MetaClient } from './metaClient';
import { HashtagRow } from '../types';

/**
 * Looks up a tracked hashtag by name, resolving and caching its Meta hashtag
 * id on first use. Meta's hashtag_search endpoint is rate-limited more
 * strictly than the media endpoints, so we only want to call it once per
 * hashtag rather than on every sync.
 */
export async function getOrCreateHashtag(name: string, metaClient: MetaClient): Promise<HashtagRow> {
  const existing = await pool.query<HashtagRow>('SELECT * FROM hashtags WHERE name = $1', [name]);
  if (existing.rows.length > 0 && existing.rows[0].meta_hashtag_id) {
    return existing.rows[0];
  }

  const metaHashtagId = await metaClient.resolveHashtagId(name);

  const upserted = await pool.query<HashtagRow>(
    `INSERT INTO hashtags (name, meta_hashtag_id)
     VALUES ($1, $2)
     ON CONFLICT (name) DO UPDATE SET meta_hashtag_id = EXCLUDED.meta_hashtag_id, updated_at = now()
     RETURNING *`,
    [name, metaHashtagId]
  );

  return upserted.rows[0];
}
