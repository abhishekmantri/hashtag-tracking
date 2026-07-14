import express from 'express';
import path from 'path';
import mediaRoutes from './routes/mediaRoutes';
import healthRoutes from './routes/healthRoutes';
import { config } from './config';

export function createApp() {
  const app = express();
  app.use(express.json());

  // Serves downloaded assets when using the local storage driver. In
  // production (S3 driver) storage_url would point straight at the bucket/
  // CDN instead, and this line would go away.
  app.use('/assets', express.static(path.resolve(config.storage.localDir)));

  app.use('/api', mediaRoutes);
  app.use('/', healthRoutes);

  return app;
}
