import { databaseUrl } from '../config/database.js';
import { formatImportSummary, runImport } from '../database/importer.js';
import { storeImporters } from '../database/importers/index.js';
import { runMigrations } from '../database/migrate.js';
import { createPool } from '../database/pool.js';

// Imports the JSON data files into PostgreSQL. It reads the files and never deletes or rewrites them.
// Usage: pnpm --filter @club-socios/backend import-json [--dry-run]
async function main() {
  const url = databaseUrl();
  if (!url) throw new Error('DATABASE_URL is not set. See docs/database.md.');
  const dryRun = process.argv.includes('--dry-run');
  // Like the migrate script: an import reads whole files and may run longer than the server's 10 s statement limit.
  const pool = createPool(url, { statementTimeoutMs: 120_000 });
  try {
    const applied = await runMigrations(pool);
    if (applied.length > 0) console.log(`Applied ${applied.length} migration(s): ${applied.join(', ')}`);
    const reports = await runImport(pool, storeImporters, { dryRun, log: (message) => console.log(message) });
    console.log(formatImportSummary(reports, dryRun));
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
