-- Cash counts (Arqueo, RNF-08): one close per business date, append-only (no edit, no delete). The expected totals
-- (by method and by concept) are a snapshot frozen when the day is closed, so they stay JSONB and their shape is checked
-- in TypeScript (cashcount.shape.ts) when read or imported. UNIQUE (business_date) is what makes a second close of the
-- same day fail, also under concurrent requests. `seq` keeps the order the closes were stored in.
-- The money columns are bigint: the counted cash may be up to 9 999 999 999 (MAX_AMOUNT), beyond 32 bits.
-- No foreign key to users: they are still a JSON file.
CREATE TABLE cash_counts (
  seq           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id            text        NOT NULL UNIQUE CHECK (id <> ''),
  business_date date        NOT NULL UNIQUE,
  expected      jsonb       NOT NULL,
  counted_cash  bigint      NOT NULL CHECK (counted_cash >= 0),
  variance      bigint      NOT NULL,
  variance_note text,
  closed_by     text        NOT NULL,
  closed_at     timestamptz NOT NULL
);
