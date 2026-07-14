import { createApp } from './app';
import { config } from './config';
import { runMigrations } from './db/migrate';
import { runInitialTopMediaSync, startRecentMediaScheduler } from './scheduler';

async function main() {
  await runMigrations();

  const app = createApp();
  app.listen(config.port, () => {
    console.log(`Server listening on port ${config.port}`);
  });

  // Best-effort: don't let a failed initial sync (e.g. Meta creds not yet
  // configured) prevent the API/scheduler from starting up.
  try {
    await runInitialTopMediaSync();
  } catch (err) {
    console.error('Initial top_media sync failed:', err);
  }

  startRecentMediaScheduler();
}

main().catch((err) => {
  console.error('Fatal error starting server', err);
  process.exit(1);
});
