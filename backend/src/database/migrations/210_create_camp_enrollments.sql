-- Summer camp enrollments: children who need not be members, so they have their own table (RNF-09, Ley 25.326: personal
-- data of minors). `member_id` is only a snapshot of the member that had the same DNI, so it has no foreign key.
-- `ends_on` is the last day of the period, inclusive. The guardian's consent is the signed paper form and is never
-- overwritten.
CREATE TABLE camp_enrollments (
  id                  text        PRIMARY KEY CHECK (id <> ''),
  first_name          text        NOT NULL CHECK (first_name <> ''),
  last_name           text        NOT NULL CHECK (last_name <> ''),
  dni                 text        NOT NULL CHECK (dni ~ '^[0-9]{7,8}$'),
  birth_date          date        NOT NULL,
  address             text        NOT NULL CHECK (address <> ''),
  own_phone           text,
  father_phone        text,
  mother_phone        text,
  email               text,
  turno               text        NOT NULL CHECK (turno IN ('morning', 'afternoon')),
  modality            text        NOT NULL CHECK (modality IN ('fortnight', 'month')),
  starts_on           date        NOT NULL,
  ends_on             date        NOT NULL,
  member_id           text,
  pickup_persons      jsonb       NOT NULL CHECK (jsonb_typeof(pickup_persons) = 'array'),
  guardian_name       text        NOT NULL CHECK (guardian_name <> ''),
  consent_given_on    date        NOT NULL,
  consent_recorded_by text        NOT NULL,
  consent_recorded_at timestamptz NOT NULL,
  created_by          text        NOT NULL,
  created_at          timestamptz NOT NULL,
  CHECK (ends_on >= starts_on),
  CHECK (father_phone IS NOT NULL OR mother_phone IS NOT NULL)
);

CREATE INDEX camp_enrollments_dni ON camp_enrollments (dni);

-- The health data of an enrollment (sensitive data under Ley 25.326), apart from it so it can be deleted on its own
-- when the season ends.
CREATE TABLE camp_medical_records (
  enrollment_id               text        PRIMARY KEY REFERENCES camp_enrollments (id) ON DELETE CASCADE,
  blood_type                  text        NOT NULL,
  allergic                    boolean     NOT NULL,
  allergy_detail              text        NOT NULL,
  asthmatic                   boolean     NOT NULL,
  epileptic                   boolean     NOT NULL,
  heart_condition             boolean     NOT NULL,
  heart_condition_detail      text        NOT NULL,
  joint_bone_condition        boolean     NOT NULL,
  joint_bone_condition_detail text        NOT NULL,
  eating_disorder             boolean     NOT NULL,
  eating_disorder_detail      text        NOT NULL,
  health_recommendations      text        NOT NULL,
  takes_medication            boolean     NOT NULL,
  medication_detail           text        NOT NULL,
  signed_by                   text        NOT NULL CHECK (signed_by <> ''),
  updated_by                  text        NOT NULL,
  updated_at                  timestamptz NOT NULL
);
