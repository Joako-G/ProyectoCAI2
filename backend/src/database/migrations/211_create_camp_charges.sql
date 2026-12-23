-- Summer camp charges: one numbered receipt for the whole modality of an enrollment, append-only. An annulment is
-- recorded on the row (never a deletion, RNF-08), so it keeps its receipt number. The child's data, the period and the
-- price are snapshots, so later changes never alter an old receipt. No medical data is ever copied here.
-- The receipt number comes from `receipt_counter` (migration 004) inside the insert's transaction. `seq` only keeps the
-- order they were stored in.
CREATE TABLE camp_charges (
  seq             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id              text        NOT NULL UNIQUE CHECK (id <> ''),
  receipt_number  integer     NOT NULL UNIQUE CHECK (receipt_number >= 1),
  request_id      text        NOT NULL CHECK (request_id <> ''),
  enrollment_id   text        NOT NULL REFERENCES camp_enrollments (id),
  child_name      text        NOT NULL CHECK (child_name <> ''),
  dni             text        NOT NULL CHECK (dni ~ '^[0-9]{7,8}$'),
  modality        text        NOT NULL CHECK (modality IN ('fortnight', 'month')),
  turno           text        NOT NULL CHECK (turno IN ('morning', 'afternoon')),
  starts_on       date        NOT NULL,
  ends_on         date        NOT NULL,
  list_price      integer     NOT NULL CHECK (list_price >= 1),
  discount        text        NOT NULL CHECK (discount IN ('none', 'member', 'agreement', 'cash')),
  discount_amount integer     NOT NULL CHECK (discount_amount >= 0),
  amount          integer     NOT NULL CHECK (amount >= 1),
  method          text        NOT NULL CHECK (method IN ('cash', 'debit', 'qr', 'transfer')),
  charge_date     date        NOT NULL,
  created_by      text        NOT NULL,
  created_at      timestamptz NOT NULL,
  annulment       jsonb,
  CHECK (amount = list_price - discount_amount),
  CHECK (discount <> 'none' OR discount_amount = 0),
  CHECK (discount <> 'cash' OR method = 'cash')
);

CREATE INDEX camp_charges_enrollment ON camp_charges (enrollment_id);

-- One payment for the whole modality: at most one live charge per enrollment.
CREATE UNIQUE INDEX camp_charges_enrollment_live ON camp_charges (enrollment_id) WHERE annulment IS NULL;

-- The idempotency key: at most one live charge per request id.
CREATE UNIQUE INDEX camp_charges_request_id_live ON camp_charges (request_id) WHERE annulment IS NULL;
