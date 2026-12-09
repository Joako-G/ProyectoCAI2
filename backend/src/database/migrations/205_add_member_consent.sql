-- Consent to the processing of personal data (RNF-09, Ley 25.326). It is one value per member, read and written with the
-- member row, so it lives in columns of `members` rather than in a table of its own: `members` is read whole by every
-- change, and a second table would only add a join. A member stored before this migration has no consent (all five
-- columns NULL); the club records it later, from the member record. The consent is never overwritten once given.
--   form          'virtual' (accepted on screen) or 'paper' (signed form the club keeps)
--   text_version  the version id of the text the member accepted; virtual only, so a later text never rewrites it
--   given_on      club date (`date`, read back as text) the member gave it
--   recorded_by   id of the user that recorded it; recorded_at is the instant
ALTER TABLE members
  ADD COLUMN consent_form         text,
  ADD COLUMN consent_text_version text,
  ADD COLUMN consent_given_on     date,
  ADD COLUMN consent_recorded_by  text,
  ADD COLUMN consent_recorded_at  timestamptz,
  ADD CONSTRAINT members_consent_shape CHECK (
    (consent_form IS NULL AND consent_text_version IS NULL AND consent_given_on IS NULL
       AND consent_recorded_by IS NULL AND consent_recorded_at IS NULL)
    OR (consent_form = 'virtual' AND consent_text_version IS NOT NULL AND consent_text_version <> ''
       AND consent_given_on IS NOT NULL AND consent_recorded_by IS NOT NULL AND consent_recorded_at IS NOT NULL)
    OR (consent_form = 'paper' AND consent_text_version IS NULL
       AND consent_given_on IS NOT NULL AND consent_recorded_by IS NOT NULL AND consent_recorded_at IS NOT NULL)
  );
