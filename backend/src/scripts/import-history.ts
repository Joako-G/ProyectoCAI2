import { basename } from 'node:path';
import ExcelJS from 'exceljs';
import { databaseUrl } from '../config/database.js';
import { runMigrations } from '../database/migrate.js';
import { createPool } from '../database/pool.js';
import { parseHistoryWorkbook } from '../modules/history/history.parser.js';
import { createPgHistoryRepository } from '../modules/history/pg-history.repository.js';
import { formatHistoryReport } from '../modules/history/history.report.js';

// Imports the club's income workbook (RF-28) as a read-only historical lookup. It only reads the file.
// Usage: pnpm --filter @club-socios/backend import-history -- <path-to-xlsx> [--dry-run]
// --dry-run reads and prints the per-sheet counts and sums and writes nothing (it needs no database).
// Without it the previously imported history is replaced in one transaction, so running it again never duplicates.
async function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  const dryRun = args.includes('--dry-run');
  const [file] = args.filter((arg) => !arg.startsWith('--'));
  if (!file) throw new Error('Usage: import-history -- <path-to-xlsx> [--dry-run]');

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(file);
  const history = parseHistoryWorkbook(workbook);
  console.log(formatHistoryReport(history, { dryRun }));
  if (dryRun) return;
  if (history.missingSheets.length > 0) throw new Error(`Nothing was imported: the workbook lacks ${history.missingSheets.join(', ')}.`);

  const url = databaseUrl();
  if (!url) throw new Error('DATABASE_URL is not set. See docs/database.md.');
  const pool = createPool(url, { statementTimeoutMs: 120_000 });
  try {
    const applied = await runMigrations(pool);
    if (applied.length > 0) console.log(`Applied ${applied.length} migration(s): ${applied.join(', ')}`);
    await createPgHistoryRepository(pool).replaceAll(history, { fileName: basename(file), importedAt: new Date().toISOString() });
    console.log('Imported. The previous history, if any, was replaced.');
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
