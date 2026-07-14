import { Pool } from 'pg';
import { config } from '../config';

export const pool = new Pool({ connectionString: config.db.connectionString });

pool.on('error', (err) => {
  // A crashed idle client shouldn't take the whole process down.
  console.error('Unexpected error on idle Postgres client', err);
});
