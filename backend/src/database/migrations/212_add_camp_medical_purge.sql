-- When the season ends the medical records are deleted (health data, Ley 25.326); the enrollments and their charges stay.
-- The enrollment remembers when its record was deleted, so the screen can say so and the data is not recorded again.
ALTER TABLE camp_enrollments ADD COLUMN medical_purged_at timestamptz;
