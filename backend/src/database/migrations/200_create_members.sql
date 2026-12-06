-- Club members (RF-01). One row per member; `seq` only keeps the order the members were created in, which is the order
-- the list has always had. The DNI and the member number are unique, so two members saved together cannot share either
-- (the service checks first, under the same lock). Club dates are `date`, read back as text so they never pass through
-- a JavaScript Date. `discipline_ids` keeps the order the member's disciplines were saved in. No foreign keys to the
-- disciplines table yet: the other modules still reference members by id only.
CREATE TABLE members (
  seq                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id                     text        NOT NULL UNIQUE CHECK (id <> ''),
  member_number          text        NOT NULL UNIQUE CHECK (member_number <> ''),
  first_name             text        NOT NULL,
  last_name              text        NOT NULL,
  dni                    text        NOT NULL UNIQUE CHECK (dni <> ''),
  birth_date             date        NOT NULL,
  category               text        NOT NULL CHECK (category IN ('Infantil', 'Cadete', 'Mayor', 'Vitalicia')),
  member_since           date        NOT NULL,
  whatsapp               text        NOT NULL,
  discipline_ids         text[]      NOT NULL DEFAULT '{}',
  email                  text,
  guardian               jsonb,
  status                 text        NOT NULL CHECK (status IN ('active', 'inactive')),
  deactivation           jsonb,
  disciplines_changed_on date,
  created_at             timestamptz NOT NULL,
  updated_at             timestamptz NOT NULL
);
