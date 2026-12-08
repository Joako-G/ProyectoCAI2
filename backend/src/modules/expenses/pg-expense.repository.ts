import type pg from 'pg';
import type { ExpenseRepository } from './expense.repository.js';
import { assertExpense } from './expense.shape.js';
import type { Expense } from './expense.types.js';

interface ExpenseRow extends Omit<Expense, 'amount' | 'createdAt'> {
  amount: string;
  createdAt: Date;
}

// The date leaves the database as text so a club date never passes through a JavaScript Date and its time zone; the
// bigint amount comes back as text and is turned into a number below (the shape check keeps it a safe integer).
const COLUMNS = `id, date::text AS date, amount::text AS amount, category, description, created_by AS "createdBy", created_at AS "createdAt"`;

// A stored row that fails the checks is refused before anyone reads it, like a wrong JSON file was.
function toExpense({ amount, createdAt, ...row }: ExpenseRow): Expense {
  return assertExpense({ ...row, amount: Number(amount), createdAt: createdAt.toISOString() }, 'in the database');
}

/** The expenses live in PostgreSQL (migration 203): an append-only table read in the order rows were stored. */
export function createPgExpenseRepository(pool: pg.Pool): ExpenseRepository {
  return {
    async list() {
      const { rows } = await pool.query<ExpenseRow>(`SELECT ${COLUMNS} FROM expenses ORDER BY seq`);
      return rows.map(toExpense);
    },
    async add(expense) {
      await pool.query(
        `INSERT INTO expenses (id, date, amount, category, description, created_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [expense.id, expense.date, expense.amount, expense.category, expense.description, expense.createdBy, expense.createdAt],
      );
    },
  };
}
