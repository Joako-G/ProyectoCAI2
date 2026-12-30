-- Scholarships (odd/tasks/scholarships.md). `scholarship_types` are the kinds the club defines; `member_scholarships` are
-- the ones granted. A kind is retired and a grant is ended or annulled, never deleted (RNF-08); the only deletion is
-- that of a registration whose collection failed, which removes the member too.
--
-- `coverage` is JSONB, one entry per concept: {"enrollment"|"socialFee"|"activityFee"|"carnetReplacement":
-- {"kind": "percent"|"amount", "value": n}}. It is always read and written whole, like the lines of a payment.
CREATE TABLE scholarship_types (
  seq             bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id              text        NOT NULL UNIQUE CHECK (id <> ''),
  name            text        NOT NULL CHECK (name <> ''),
  name_key        text        NOT NULL,
  coverage        jsonb       NOT NULL CHECK (jsonb_typeof(coverage) = 'object'),
  -- How many months a grant lasts unless the secretary says otherwise; NULL means no expiry.
  duration_months integer     CHECK (duration_months BETWEEN 1 AND 120),
  -- Whether what is left to pay of an activity fee takes the late surcharge.
  surcharge       boolean     NOT NULL,
  status          text        NOT NULL CHECK (status IN ('active', 'inactive')),
  created_at      timestamptz NOT NULL,
  CONSTRAINT scholarship_types_name_key_unique UNIQUE (name_key)
);

-- A grant copies the kind's name, coverage and surcharge: debt is derived from it every time, so editing the kind must
-- not rewrite months already charged. Months are inclusive; `through_period` NULL means no expiry. Two live grants of one
-- member never share a month: the repository checks it under a lock. No foreign key to members, like the payments.
CREATE TABLE member_scholarships (
  seq            bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id             text        NOT NULL UNIQUE CHECK (id <> ''),
  member_id      text        NOT NULL CHECK (member_id <> ''),
  type_id        text        NOT NULL,
  name           text        NOT NULL,
  coverage       jsonb       NOT NULL CHECK (jsonb_typeof(coverage) = 'object'),
  surcharge      boolean     NOT NULL,
  from_period    text        NOT NULL CHECK (from_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  through_period text        CHECK (through_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  note           text,
  granted_by     text        NOT NULL,
  granted_at     timestamptz NOT NULL,
  annulled_by    text,
  annulled_at    timestamptz,
  CHECK (through_period IS NULL OR through_period >= from_period),
  CHECK ((annulled_by IS NULL) = (annulled_at IS NULL))
);
CREATE INDEX member_scholarships_member_id ON member_scholarships (member_id);

-- The two kinds the club grants today (owner, 2026-12-30). Both can be edited or retired.
INSERT INTO scholarship_types (id, name, name_key, coverage, duration_months, surcharge, status, created_at) VALUES
  ('scholarship-total', 'Beca total', 'beca total',
   '{"enrollment": {"kind": "percent", "value": 100}, "socialFee": {"kind": "percent", "value": 100}, "activityFee": {"kind": "percent", "value": 100}, "carnetReplacement": {"kind": "percent", "value": 100}}',
   12, true, 'active', now()),
  ('scholarship-half', 'Media beca', 'media beca',
   '{"enrollment": {"kind": "percent", "value": 0}, "socialFee": {"kind": "percent", "value": 0}, "activityFee": {"kind": "percent", "value": 100}, "carnetReplacement": {"kind": "percent", "value": 0}}',
   12, true, 'active', now());
