import fs from 'fs';
import path from 'path';
import { pool } from './index';

const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'migrations');

async function ensureMigrationsTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

async function getAppliedMigrations(): Promise<Set<string>> {
  const res = await pool.query('SELECT name FROM schema_migrations');
  return new Set(res.rows.map((r) => r.name));
}

/**
 * Applies any .sql files in /migrations that haven't been applied yet, in
 * filename order, each in its own transaction. Deliberately simple (no
 * external migration framework) since the requirement is just "tables are
 * created through migrations, not hand-run DDL" -- this satisfies that with
 * plain, readable SQL files that are easy to review in a PR.
 */
export async function runMigrations() {
  await ensureMigrationsTable();
  const applied = await getAppliedMigrations();

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    if (applied.has(file)) continue;

    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf-8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      console.log(`Applied migration: ${file}`);
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`Failed to apply migration: ${file}`, err);
      throw err;
    } finally {
      client.release();
    }
  }

  console.log('Database schema is up to date.');
}

if (require.main === module) {
  runMigrations()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}
