import { Router, Request, Response } from 'express';
import { pool } from '../db';

const router = Router();

interface Cursor {
  t: string | null; // media_timestamp of the last row on the previous page
  id: number; // tiebreaker for rows with an identical (or null) timestamp
}

function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify(c)).toString('base64url');
}

function decodeCursor(raw: string): Cursor {
  const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf-8'));
  if (typeof parsed.id !== 'number') throw new Error('Invalid cursor');
  return parsed;
}

/**
 * GET /api/hashtags/:hashtag/media
 *
 * Cursor-based (keyset) pagination rather than OFFSET/LIMIT: with a
 * background job continuously inserting new rows, an offset-based "page 2"
 * can shift under you and skip or repeat rows. A cursor built from the last
 * row's (media_timestamp, id) doesn't have that problem and stays fast as
 * the table grows, since it's answered by the idx_media_hashtag_timestamp
 * index instead of a full sort.
 *
 * Query params:
 *  - limit: page size (default 20, max 100)
 *  - cursor: opaque token from the previous page's `paging.next_cursor`
 *  - media_type: optional filter (IMAGE | VIDEO | CAROUSEL_ALBUM)
 *  - source: optional filter (top | recent) -- which sync surfaced the media
 */
router.get('/hashtags/:hashtag/media', async (req: Request, res: Response) => {
  const { hashtag } = req.params;
  const limit = Math.min(parseInt((req.query.limit as string) || '20', 10), 100);
  const mediaType = req.query.media_type as string | undefined;
  const source = req.query.source as string | undefined;

  const hashtagRes = await pool.query('SELECT id FROM hashtags WHERE name = $1', [hashtag]);
  if (hashtagRes.rows.length === 0) {
    return res.status(404).json({ error: `Hashtag "${hashtag}" is not tracked` });
  }
  const hashtagId = hashtagRes.rows[0].id;

  const conditions: string[] = ['hashtag_id = $1'];
  const params: any[] = [hashtagId];

  if (mediaType) {
    params.push(mediaType);
    conditions.push(`media_type = $${params.length}`);
  }
  if (source === 'top') conditions.push('seen_in_top = true');
  if (source === 'recent') conditions.push('seen_in_recent = true');

  let cursor: Cursor | undefined;
  if (req.query.cursor) {
    try {
      cursor = decodeCursor(req.query.cursor as string);
    } catch {
      return res.status(400).json({ error: 'Invalid cursor' });
    }
  }

  if (cursor) {
    params.push(cursor.t);
    params.push(cursor.id);
    conditions.push(
      `(COALESCE(media_timestamp, 'epoch'), id) < (COALESCE($${params.length - 1}::timestamptz, 'epoch'), $${params.length})`
    );
  }

  params.push(limit + 1); // fetch one extra row to know if there's a next page
  const sql = `
    SELECT id, meta_media_id, media_type, caption, permalink, storage_url,
           thumbnail_storage_url, like_count, comments_count, media_timestamp,
           seen_in_top, seen_in_recent, asset_status
    FROM media
    WHERE ${conditions.join(' AND ')}
    ORDER BY media_timestamp DESC NULLS LAST, id DESC
    LIMIT $${params.length}
  `;

  const result = await pool.query(sql, params);
  const hasMore = result.rows.length > limit;
  const rows = hasMore ? result.rows.slice(0, limit) : result.rows;

  const nextCursor =
    hasMore && rows.length > 0
      ? encodeCursor({ t: rows[rows.length - 1].media_timestamp, id: rows[rows.length - 1].id })
      : null;

  res.json({
    data: rows,
    paging: {
      limit,
      next_cursor: nextCursor,
    },
  });
});

export default router;
