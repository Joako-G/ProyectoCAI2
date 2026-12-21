-- One-off reset of the club database, run on 2026-12-20 before the configurable member categories
-- (odd/tasks/configuracion-categorias.md, T1). The owner confirmed every row was test data.
--
-- NOT wired into package.json on purpose. There is no "delete a member" anywhere in the system --
-- the club deactivates and never deletes (member.routes.ts has no delete route) -- so this must stay
-- a deliberate, typed-out command and never a button two secretaries could reach.
--
-- Run it with the database up, after taking a backup:
--   docker exec club-socios-db-1 pg_dump -U club -d club_socios -Fc > <somewhere>/database.dump
--   docker exec -i club-socios-db-1 psql -U club -d club_socios -v ON_ERROR_STOP=1 < scripts/reset-test-data.sql
--
-- Survivors, by the owner's decision: `disciplines`, `users`, `pricing_config` (the tariffs already
-- loaded), plus `schema_migrations`. Everything else goes.
--
-- A table added to the schema later is NOT covered here: no table carries a real `REFERENCES members`
-- (every `member_id` is a plain `text` column with a CHECK), so nothing cascades and nothing warns you.
-- Whoever adds a table adds it to this list by hand.

BEGIN;

-- RESTART IDENTITY because almost every table keys on `seq bigint GENERATED ALWAYS AS IDENTITY`;
-- without it the new rows keep counting from where the test data stopped.
TRUNCATE TABLE
  members,
  memberships,
  deregistrations,
  activity_pauses,
  payments,
  trial_classes,
  member_standings,
  standing_history,
  standing_run,
  rental_spaces,
  rental_tenants,
  rental_agreements,
  rental_charges,
  cash_counts,
  expenses,
  history_months,
  history_receipts,
  access_entries,
  face_profiles,
  audit_entries,
  sessions
RESTART IDENTITY;

-- `receipt_counter` is NOT truncated: it is the single-row, gap-free receipt series (migration 004),
-- and `receiptCounter.next()` reads it with `UPDATE ... RETURNING` then `result.rows[0]!.last_number`.
-- With the row gone that non-null assertion throws on the first receipt of the next payment, and the
-- migration that inserted the row never runs again. So the row stays and the series goes back to zero.
UPDATE receipt_counter SET last_number = 0;

COMMIT;
