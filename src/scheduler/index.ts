import cron from 'node-cron';
import { config } from '../config';
import { getOrCreateHashtag } from '../services/hashtagService';
import { runIngestionSync } from '../services/ingestionService';
import { MetaClient } from '../services/metaClient';

const metaClient = new MetaClient();

/**
 * top_media is run once at startup (and can be re-triggered manually via the
 * seedHashtag script) rather than on a recurring schedule: it's Meta's
 * curated "best of" for the hashtag, which doesn't churn nearly as fast as
 * recent_media, so polling it every few hours would mostly just re-confirm
 * the same top posts.
 */
export async function runInitialTopMediaSync(): Promise<void> {
  const hashtag = await getOrCreateHashtag(config.ingestion.hashtag, metaClient);
  console.log(`Running initial top_media sync for #${config.ingestion.hashtag}`);
  await runIngestionSync(hashtag, 'top');
}

/**
 * recent_media is what actually needs to run on a cadence, since new posts
 * are constantly tagged with #matcha. Every 3 hours per the spec.
 */
export function startRecentMediaScheduler(): void {
  console.log(`Scheduling recent_media sync with cron "${config.ingestion.recentSyncCronExpr}"`);

  cron.schedule(config.ingestion.recentSyncCronExpr, async () => {
    try {
      const hashtag = await getOrCreateHashtag(config.ingestion.hashtag, metaClient);
      console.log(`Running scheduled recent_media sync for #${config.ingestion.hashtag}`);
      await runIngestionSync(hashtag, 'recent');
    } catch (err) {
      // A single failed sync should never crash the process -- the next
      // scheduled run (or a manual trigger) will simply try again.
      console.error('Scheduled recent_media sync failed', err);
    }
  });
}
