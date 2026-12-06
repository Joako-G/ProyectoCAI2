-- Member payments (RF-14): one receipt each, append-only. An annulment is recorded on the payment (never a deletion,
-- RNF-08), so an annulled payment keeps its receipt number. `seq` only keeps the order the payments were stored in.
--
-- `lines` is a JSONB snapshot of what was charged: the payment is always read and written whole, nothing queries or
-- joins by line, and later tariff or rule changes must never alter it, so a child table would add joins and nothing else.
-- `registration` (first-time registration) and `annulment` are JSONB for the same reason: small, optional, read whole.
--
-- The receipt number comes from `receipt_counter` (migration 004) inside the insert's transaction; UNIQUE here is the
-- second line of defense. "A concept cannot be paid twice" is NOT a constraint: it depends on the member's whole history
-- (annulled payments free their concepts), so the service checks it while holding a per-member advisory lock.
-- No foreign key to members yet: the members table is still a JSON file.
CREATE TABLE payments (
  seq            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id             text        NOT NULL UNIQUE CHECK (id <> ''),
  receipt_number integer     NOT NULL UNIQUE CHECK (receipt_number >= 1),
  member_id      text        NOT NULL CHECK (member_id <> ''),
  method         text        NOT NULL CHECK (method IN ('cash', 'debit', 'qr', 'transfer')),
  payment_date   date        NOT NULL,
  lines          jsonb       NOT NULL CHECK (jsonb_typeof(lines) = 'array'),
  total          integer     NOT NULL,
  registration   jsonb,
  created_by     text        NOT NULL,
  created_at     timestamptz NOT NULL,
  request_id     text,
  annulment      jsonb
);

CREATE INDEX payments_member_id ON payments (member_id);

-- The idempotency key: at most one live payment per request id. An annulled payment frees its key, as a retry after an
-- annulment registers again.
CREATE UNIQUE INDEX payments_request_id_live ON payments (request_id) WHERE request_id IS NOT NULL AND annulment IS NULL;
