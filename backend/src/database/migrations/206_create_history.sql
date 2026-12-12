-- Historical income lookup (RF-28): the club's income workbook, read-only. It is loaded by the import-history command and
-- never edited by the API. Re-importing replaces both tables inside one transaction.
-- A month keeps the sheet's own header labels (column A up to TOTAL) because they differ from month to month. `column_totals`
-- holds the sum of each money column and then of TOTAL over the receipt rows.
-- No foreign keys to members or payments: the workbook is a record of what the club wrote, kept exactly as written.
CREATE TABLE history_months (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  period        text          NOT NULL UNIQUE CHECK (period ~ '^[0-9]{4}-[0-9]{2}$'),
  sheet_name    text          NOT NULL UNIQUE CHECK (sheet_name <> ''),
  labels        text[]        NOT NULL,
  money_first   integer       NOT NULL CHECK (money_first >= 0),
  receipt_count integer       NOT NULL CHECK (receipt_count >= 0),
  column_totals numeric(16,2)[] NOT NULL,
  source_file   text          NOT NULL,
  imported_at   timestamptz   NOT NULL
);

-- `cells` are the values of columns A..TOTAL as the sheet shows them (JSON array of text, numbers and nulls; dates as
-- YYYY-MM-DD text). `sheet_row` is the row number in the sheet. The typed columns exist for searching and grouping; they are read from the same row.
CREATE TABLE history_receipts (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  month_id       bigint        NOT NULL REFERENCES history_months (id) ON DELETE CASCADE,
  sheet_row      integer       NOT NULL CHECK (sheet_row >= 2),
  cells          jsonb         NOT NULL CHECK (jsonb_typeof(cells) = 'array'),
  receipt_number text,
  receipt_date   date,
  name           text,
  dni            text,
  total          numeric(16,2),
  UNIQUE (month_id, sheet_row)
);

CREATE INDEX history_receipts_name_idx ON history_receipts (lower(name));
CREATE INDEX history_receipts_dni_idx ON history_receipts (dni);
CREATE INDEX history_receipts_number_idx ON history_receipts (receipt_number);
