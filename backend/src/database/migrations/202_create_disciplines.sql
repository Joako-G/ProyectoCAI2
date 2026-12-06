-- The club's disciplines (RF-03). `seq` only keeps the order they were created in. Names are unique ignoring case and
-- accents, inactive disciplines included, as the service has always checked: `name_key` holds the folded name (the
-- same `foldText` the service uses) under a UNIQUE constraint. `teachers` keeps the order the names were saved in and
-- `lead_teacher` is one of them (CHECK). `created_at` stays text because records saved before the club kept ISO
-- instants hold a bare date; `deactivated_at` is a club date, read back as text. Trial class settings are optional
-- (no price means no trial class can be charged); the price is bigint because the largest amount the club accepts
-- (MAX_AMOUNT, 9 999 999 999) does not fit in 32 bits. No foreign keys: members and memberships refer to a discipline by id.
CREATE TABLE disciplines (
  seq                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id                    text    NOT NULL UNIQUE CHECK (id <> ''),
  name                  text    NOT NULL CHECK (name <> ''),
  name_key              text    NOT NULL,
  status                text    NOT NULL CHECK (status IN ('active', 'inactive')),
  teachers              text[]  NOT NULL CHECK (cardinality(teachers) >= 1),
  lead_teacher          text    NOT NULL,
  lead_teacher_id       text,
  trial_class_price     bigint  CHECK (trial_class_price >= 0),
  trial_class_limit     integer NOT NULL CHECK (trial_class_limit >= 0),
  created_at            text,
  deactivated_at        date,
  CONSTRAINT disciplines_name_key_unique UNIQUE (name_key),
  CHECK (lead_teacher = ANY (teachers))
);
