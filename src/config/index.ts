import dotenv from 'dotenv';

dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || '3000', 10),

  db: {
    connectionString:
      process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/meta_ingestion',
  },

  meta: {
    accessToken: process.env.META_ACCESS_TOKEN || '',
    // The IG business/creator account used as the "querying user" for
    // hashtag endpoints -- Meta requires this even though we only care
    // about public hashtag content, not this account's own media.
    igUserId: process.env.META_IG_USER_ID || '',
    graphApiBaseUrl: process.env.META_GRAPH_API_BASE_URL || 'https://graph.facebook.com/v19.0',
  },

  ingestion: {
    hashtag: process.env.TRACKED_HASHTAG || 'matcha',
    maxItemsPerSync: parseInt(process.env.MAX_ITEMS_PER_SYNC || '500', 10),
    pageSize: parseInt(process.env.PAGE_SIZE || '50', 10),
    // Every 3 hours by default, per spec.
    recentSyncCronExpr: process.env.RECENT_SYNC_CRON || '0 */3 * * *',
  },

  storage: {
    driver: process.env.STORAGE_DRIVER || 'local', // 'local' | 's3' (s3 not implemented, see README)
    localDir: process.env.STORAGE_LOCAL_DIR || './storage',
    publicBaseUrl: process.env.STORAGE_PUBLIC_BASE_URL || 'http://localhost:3000/assets',
  },
};
