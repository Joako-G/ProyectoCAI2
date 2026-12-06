-- Account standings (RF-26): a read model of every active member's standing with the date it began, plus an append-only
-- history of every change of standing (kept with no expiry; it cannot be regenerated from the payments).
-- `member_standings` holds one row per tracked member; the run replaces it (a member who is no longer active is deleted).
-- `standing_history` only ever grows: `seq` keeps the order the changes were written in. There is no natural unique key:
-- the same member may legitimately change standing twice in one run instant under a fixed test clock, so the run's
-- advisory lock (taken by the repository) is what keeps two overlapping runs from writing the same change twice.
-- `standing_run` is a one-row table with the instant of the last run (an absent row reads as "never run").
-- Club dates are `date`, instants are `timestamptz`. No foreign key to members: they are still a JSON file.
CREATE TABLE member_standings (
  member_id       text    PRIMARY KEY CHECK (member_id <> ''),
  standing        text    NOT NULL CHECK (standing IN ('up_to_date', 'debtor', 'deregistered')),
  since           date    NOT NULL,
  due_months      integer NOT NULL CHECK (due_months >= 0),
  last_payment_on date
);

CREATE TABLE standing_history (
  seq           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  member_id     text        NOT NULL CHECK (member_id <> ''),
  from_standing text CHECK (from_standing IN ('up_to_date', 'debtor', 'deregistered')),
  to_standing   text        NOT NULL CHECK (to_standing IN ('up_to_date', 'debtor', 'deregistered')),
  changed_on    date        NOT NULL,
  recorded_at   timestamptz NOT NULL
);

CREATE INDEX standing_history_member ON standing_history (member_id, seq);

CREATE TABLE standing_run (
  id           boolean     PRIMARY KEY DEFAULT true CHECK (id),
  evaluated_at timestamptz NOT NULL
);
