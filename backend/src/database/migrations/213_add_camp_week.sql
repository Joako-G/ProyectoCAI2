-- The camp can also be taken by the week, at its own price. A season saved before this gets the agreed price.
ALTER TABLE camp_enrollments
  DROP CONSTRAINT camp_enrollments_modality_check,
  ADD CONSTRAINT camp_enrollments_modality_check CHECK (modality IN ('week', 'fortnight', 'month'));

ALTER TABLE camp_charges
  DROP CONSTRAINT camp_charges_modality_check,
  ADD CONSTRAINT camp_charges_modality_check CHECK (modality IN ('week', 'fortnight', 'month'));

ALTER TABLE camp_season
  ADD COLUMN week_price bigint NOT NULL DEFAULT 70000 CHECK (week_price > 0),
  ADD CHECK (member_discount_amount < week_price),
  ADD CHECK (cash_discount_amount < week_price);

-- Only the rows already stored take that price; from now on the server always gives one.
ALTER TABLE camp_season ALTER COLUMN week_price DROP DEFAULT;
