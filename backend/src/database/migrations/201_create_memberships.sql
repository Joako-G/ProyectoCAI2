-- A member's dated periods in a discipline, derived from the member's disciplines and never deleted: ending one is
-- logical. `seq` only keeps the order they were opened in. A member has at most one ACTIVE membership per discipline,
-- which the partial unique index enforces on top of the sync that keeps the history. No foreign keys to members or
-- disciplines yet: the disciplines are still a JSON file.
CREATE TABLE memberships (
  seq           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id            text        NOT NULL UNIQUE CHECK (id <> ''),
  member_id     text        NOT NULL CHECK (member_id <> ''),
  discipline_id text        NOT NULL CHECK (discipline_id <> ''),
  start_date    date        NOT NULL,
  status        text        NOT NULL CHECK (status IN ('active', 'ended')),
  end_date      date,
  end_reason    text,
  created_at    timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL,
  CHECK (status = 'active' OR end_date IS NOT NULL)
);

CREATE UNIQUE INDEX memberships_one_active_per_member_discipline ON memberships (member_id, discipline_id) WHERE status = 'active';
CREATE INDEX memberships_by_member ON memberships (member_id);
