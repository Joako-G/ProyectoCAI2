-- A member reaching deregistration (RF-26, RNF-13): while a record is open the member's debt is frozen through
-- `frozen_through`. At most one record per member is open, which the partial unique index enforces, so two evaluations
-- running together cannot both open one. Re-registering closes the record by setting `closed_on`; closed records
-- stay as history. `seq` only keeps the order the records were opened in. No foreign key to members yet: the members
-- table is still a JSON file.
CREATE TABLE deregistrations (
  seq             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  member_id       text        NOT NULL CHECK (member_id <> ''),
  deregistered_on date        NOT NULL,
  frozen_through  text        NOT NULL CHECK (frozen_through ~ '^\d{4}-\d{2}$'),
  recorded_at     timestamptz NOT NULL,
  closed_on       date
);

CREATE UNIQUE INDEX deregistrations_one_open_per_member ON deregistrations (member_id) WHERE closed_on IS NULL;
