-- Audit log (RF-27): append-only (RNF-08), no edit or delete. `seq` keeps the order entries were appended, which is the
-- order the log is read in. The actor is a snapshot of who did it (a user's name can change later).
-- The action and the entity type are not CHECKed here: both lists grow with the modules (AUDIT_ACTIONS and
-- AUDIT_ENTITY_TYPES in audit.types.ts), a CHECK would need a migration for every new kind, and the repository refuses
-- to read an entry outside those lists (audit.shape.ts). The log names records and changed fields, never their values.
-- No foreign key to users: they are still a JSON file.
CREATE TABLE audit_entries (
  seq            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id             text        NOT NULL UNIQUE CHECK (id <> ''),
  at             timestamptz NOT NULL,
  actor_id       text        NOT NULL,
  actor_name     text        NOT NULL,
  actor_role     text        NOT NULL,
  action         text        NOT NULL,
  entity_type    text        NOT NULL,
  entity_id      text        NOT NULL,
  changed_fields text[]      NOT NULL DEFAULT '{}'
);

CREATE INDEX audit_entries_at_idx ON audit_entries (at);
