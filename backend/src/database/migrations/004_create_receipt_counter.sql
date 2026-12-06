-- The one correlative series of receipt numbers (RF-14), shared by payments, trial classes and rentals. A single
-- row, so taking a number is `UPDATE ... RETURNING` inside the caller's transaction: concurrent writers queue on the
-- row lock, and a rollback undoes the increment, so the series never has a gap (a sequence would skip numbers).
CREATE TABLE receipt_counter (
  id          boolean PRIMARY KEY DEFAULT true CHECK (id),
  last_number integer NOT NULL CHECK (last_number >= 0)
);

INSERT INTO receipt_counter (id, last_number) VALUES (true, 0);
