-- User accounts (RNF-07) and their login sessions. `seq` keeps the order accounts were added, which is the order the
-- users screen lists them in. The email is unique ignoring case, so two accounts can never sign in with the same address.
-- The role is not CHECKed: the roles from before the role-based authorization are mapped when an account is read or
-- imported (user.types.ts), and an unknown role simply has no capabilities. Only teachers carry `discipline_ids`.
-- No foreign key from the audit log to users: it keeps a snapshot of who acted, and an account is only deactivated.
CREATE TABLE users (
  seq            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id             text    NOT NULL UNIQUE CHECK (id <> ''),
  name           text    NOT NULL,
  email          text    NOT NULL,
  password_hash  text    NOT NULL,
  role           text    NOT NULL,
  active         boolean NOT NULL,
  discipline_ids text[]  NOT NULL DEFAULT '{}'
);

CREATE UNIQUE INDEX users_email_lower_unique ON users (lower(email));

-- A session is identified by the SHA-256 of its random token, never by the token, so reading this table does not let
-- anyone sign in. It goes away with its account. Rows are removed on logout, on expiry and when an account's password
-- changes or the account is deactivated.
CREATE TABLE sessions (
  token_hash   text        PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id      text        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX sessions_last_seen_at_idx ON sessions (last_seen_at);
