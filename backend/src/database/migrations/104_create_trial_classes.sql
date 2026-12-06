-- Trial classes (RF-24): one numbered receipt each for a person who is not necessarily a member, append-only. An
-- annulment is recorded on the row (never a deletion, RNF-08), so an annulled trial class keeps its receipt number.
-- `seq` only keeps the order they were stored in. The discipline name, teacher and price are snapshots, as on the receipt.
--
-- The receipt number comes from `receipt_counter` (migration 004) inside the insert's transaction; UNIQUE here is the
-- second line of defense. The per-person limit is NOT a constraint: it depends on the discipline's current limit and
-- on which rows are annulled, so the service checks it while holding an advisory lock per (dni, discipline).
-- No foreign key to disciplines or users yet: those are still JSON files.
CREATE TABLE trial_classes (
  seq             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id              text        NOT NULL UNIQUE CHECK (id <> ''),
  receipt_number  integer     NOT NULL UNIQUE CHECK (receipt_number >= 1),
  request_id      text        NOT NULL CHECK (request_id <> ''),
  dni             text        NOT NULL CHECK (dni ~ '^[0-9]{7,8}$'),
  first_name      text        NOT NULL,
  last_name       text        NOT NULL,
  discipline_id   text        NOT NULL CHECK (discipline_id <> ''),
  discipline_name text        NOT NULL,
  teacher_id      text,
  teacher_name    text        NOT NULL,
  amount          integer     NOT NULL CHECK (amount >= 1),
  method          text        NOT NULL CHECK (method IN ('cash', 'debit', 'qr', 'transfer')),
  trial_date      date        NOT NULL,
  created_by      text        NOT NULL,
  created_at      timestamptz NOT NULL,
  annulment       jsonb
);

CREATE INDEX trial_classes_person ON trial_classes (dni, discipline_id);

-- The idempotency key: at most one live trial class per request id. An annulled one frees its key.
CREATE UNIQUE INDEX trial_classes_request_id_live ON trial_classes (request_id) WHERE annulment IS NULL;
