import type pg from 'pg';
import { withTransaction, type Queryable } from './transaction.js';

/** What one store's importer reports: rows read from its JSON file, rows inserted, rows already there or rejected. */
export interface StoreImportCounts {
  read: number;
  inserted: number;
  skipped: number;
}

export interface StoreImportReport extends StoreImportCounts {
  store: string;
}

export interface ImportContext {
  /** The transaction every importer shares; use it for every statement. */
  client: Queryable;
  log: (message: string) => void;
}

/**
 * One importer per migrated store (T2 to T7 each add one). `run` reads the store's JSON file with the existing shape
 * checks, inserts idempotently (a second run inserts nothing: use `ON CONFLICT DO NOTHING` on the natural key), and
 * returns its counts. It must never delete or rewrite the JSON file. A store that sets the receipt counter calls
 * `receiptCounter.ensureAtLeast` with the highest number it imported.
 */
export interface StoreImporter {
  store: string;
  run(context: ImportContext): Promise<StoreImportCounts>;
}

export interface ImportOptions {
  /** Runs every importer for real counts, then rolls the transaction back so nothing is written. */
  dryRun?: boolean;
  log?: (message: string) => void;
}

class DryRunRollback extends Error {
  constructor(readonly reports: StoreImportReport[]) {
    super('dry run');
  }
}

/** Runs the importers in order inside ONE transaction: a failure in any store leaves the database untouched. */
export async function runImport(pool: pg.Pool, importers: readonly StoreImporter[], { dryRun = false, log = () => undefined }: ImportOptions = {}): Promise<StoreImportReport[]> {
  try {
    return await withTransaction(pool, async (client) => {
      const reports: StoreImportReport[] = [];
      for (const importer of importers) {
        try {
          reports.push({ store: importer.store, ...(await importer.run({ client, log })) });
        } catch (error) {
          throw new Error(`Import of ${importer.store} failed: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      if (dryRun) throw new DryRunRollback(reports);
      return reports;
    });
  } catch (error) {
    if (error instanceof DryRunRollback) return error.reports;
    throw error;
  }
}

export function formatImportSummary(reports: readonly StoreImportReport[], dryRun: boolean): string {
  if (reports.length === 0) return 'No stores to import yet.';
  const lines = reports.map((report) => `${report.store}: read ${report.read}, inserted ${report.inserted}, skipped ${report.skipped}`);
  return [...lines, dryRun ? 'Dry run: nothing was written.' : 'Import committed. The JSON files were not touched.'].join('\n');
}
