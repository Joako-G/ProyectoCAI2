import { assertExpenses } from '../../modules/expenses/expense.shape.js';
import type { StoreImporter } from '../importer.js';
import { readJsonFileIfPresent } from './json-file.js';

/**
 * Imports `expenses.json` in file order, keeping ids, authors and creation times. Idempotent: an expense whose id is
 * already stored is skipped. The file is never changed or deleted.
 */
export function createExpensesImporter(filePath: string): StoreImporter {
  return {
    store: 'expenses',
    async run({ client }) {
      const parsed = await readJsonFileIfPresent(filePath);
      if (parsed === undefined) return { read: 0, inserted: 0, skipped: 0 };
      const expenses = assertExpenses(parsed, `file ${filePath}`);
      let inserted = 0;
      for (const expense of expenses) {
        const result = await client.query(
          `INSERT INTO expenses (id, date, amount, category, description, created_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) DO NOTHING`,
          [expense.id, expense.date, expense.amount, expense.category, expense.description, expense.createdBy, expense.createdAt],
        );
        inserted += result.rowCount ?? 0;
      }
      return { read: expenses.length, inserted, skipped: expenses.length - inserted };
    },
  };
}
