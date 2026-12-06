-- Rentals (RF-16): the spaces the club rents, the tenants, the agreements between them and the numbered rent charges.
-- Nothing is deleted: a space, tenant or agreement is deactivated, and a charge is annulled (RNF-08), keeping its
-- receipt number. `seq` only keeps the order each table's rows were stored in. All four tables belong to this module, so
-- they reference each other with foreign keys; no foreign key to other modules' tables yet (still JSON files).

CREATE TABLE rental_spaces (
  seq        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id         text        NOT NULL UNIQUE CHECK (id <> ''),
  name       text        NOT NULL,
  -- The name with case and accents folded away (the service's `foldText`): names are unique ignoring both, inactive spaces included.
  name_key   text        NOT NULL,
  active     boolean     NOT NULL,
  created_at timestamptz NOT NULL,
  CONSTRAINT rental_spaces_name_key_unique UNIQUE (name_key)
);

CREATE TABLE rental_tenants (
  seq        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id         text        NOT NULL UNIQUE CHECK (id <> ''),
  name       text        NOT NULL,
  contact    text,
  tax_id     text        CHECK (tax_id ~ '^[0-9]{7,11}$'),
  active     boolean     NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE TABLE rental_agreements (
  seq            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id             text        NOT NULL UNIQUE CHECK (id <> ''),
  tenant_id      text        NOT NULL REFERENCES rental_tenants (id),
  space_id       text        NOT NULL REFERENCES rental_spaces (id),
  monthly_amount integer     NOT NULL CHECK (monthly_amount >= 1),
  active         boolean     NOT NULL,
  created_at     timestamptz NOT NULL
);

-- One active agreement per tenant and space; any number of inactive ones.
CREATE UNIQUE INDEX rental_agreements_active_pair ON rental_agreements (tenant_id, space_id) WHERE active;

CREATE TABLE rental_charges (
  seq                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id                 text        NOT NULL UNIQUE CHECK (id <> ''),
  -- From `receipt_counter` (migration 004) inside the insert's transaction; UNIQUE is the second line of defense.
  receipt_number     integer     NOT NULL UNIQUE CHECK (receipt_number >= 1),
  request_id         text        NOT NULL CHECK (request_id <> ''),
  tenant_id          text        NOT NULL REFERENCES rental_tenants (id),
  tenant_name        text        NOT NULL,
  space_id           text        NOT NULL REFERENCES rental_spaces (id),
  space_name         text        NOT NULL,
  agreement_id       text        REFERENCES rental_agreements (id),
  period             text        NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  amount             integer     NOT NULL CHECK (amount >= 1),
  method             text        NOT NULL CHECK (method IN ('cash', 'debit', 'qr', 'transfer')),
  transfer_reference text,
  transfer_date      date,
  charge_date        date        NOT NULL,
  created_by         text        NOT NULL,
  created_at         timestamptz NOT NULL,
  annulment          jsonb
);

-- The idempotency key: at most one live charge per request id. An annulled charge frees its key.
CREATE UNIQUE INDEX rental_charges_request_id_live ON rental_charges (request_id) WHERE annulment IS NULL;
-- One receipt per tenant, space and month; an annulled charge frees the month again.
CREATE UNIQUE INDEX rental_charges_month_live ON rental_charges (tenant_id, space_id, period) WHERE annulment IS NULL;
