-- A secretary's mark that a member did not use a discipline in a month: that month owes the social fee but not the
-- activity fee. One mark per member, discipline and month, which the unique constraint enforces. `seq` only keeps the
-- order the marks were made in. No foreign keys to members or disciplines yet: those are still JSON files.
CREATE TABLE activity_pauses (
  seq           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id            text        NOT NULL UNIQUE CHECK (id <> ''),
  member_id     text        NOT NULL CHECK (member_id <> ''),
  discipline_id text        NOT NULL CHECK (discipline_id <> ''),
  period        text        NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  marked_by     text        NOT NULL CHECK (marked_by <> ''),
  marked_at     timestamptz NOT NULL,
  UNIQUE (member_id, discipline_id, period)
);
