/**
 * Manual trigger for one ingestion sync, without waiting for the server/
 * scheduler. Useful for local testing:
 *
 *   npm run sync:manual -- --type=top
 *   npm run sync:manual -- --type=recent
 */
import { config } from '../config';
import { runMigrations } from '../db/migrate';
import { getOrCreateHashtag } from '../services/hashtagService';
import { runIngestionSync } from '../services/ingestionService';
import { MetaClient } from '../services/metaClient';
import { SyncType } from '../types';

function parseSyncType(): SyncType {
  const arg = process.argv.find((a) => a.startsWith('--type='));
  const value = arg?.split('=')[1];
  if (value === 'recent') return 'recent';
  return 'top';
}

async function main() {
  await runMigrations();

  const syncType = parseSyncType();
  const metaClient = new MetaClient();
  const hashtag = await getOrCreateHashtag(config.ingestion.hashtag, metaClient);

  console.log(`Running manual ${syncType} sync for #${hashtag.name}...`);
  await runIngestionSync(hashtag, syncType);
  console.log('Done.');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
