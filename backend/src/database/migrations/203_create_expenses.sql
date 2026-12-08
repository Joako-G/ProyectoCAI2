-- Expenses: append-only (RNF-08), no edit, delete or annulment. `seq` keeps the order the expenses were stored in.
-- The category list mirrors EXPENSE_CATEGORIES (expense.types.ts, PROVISIONAL E1); changing it needs a new migration.
-- The amount is bigint: it may be up to 9 999 999 999 (MAX_AMOUNT), beyond 32 bits.
-- No foreign key to users: they are still a JSON file.
CREATE TABLE expenses (
  seq         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id          text        NOT NULL UNIQUE CHECK (id <> ''),
  date        date        NOT NULL,
  amount      bigint      NOT NULL CHECK (amount > 0),
  category    text        NOT NULL CHECK (category IN ('services', 'maintenance', 'supplies', 'salaries', 'other')),
  description text        NOT NULL,
  created_by  text        NOT NULL,
  created_at  timestamptz NOT NULL
);

CREATE INDEX expenses_date_idx ON expenses (date);
