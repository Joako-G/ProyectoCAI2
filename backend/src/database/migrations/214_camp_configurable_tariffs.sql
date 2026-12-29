-- The camp's prices and discounts become two lists the club edits (RNF-13), instead of one column each. The season saved
-- until now keeps its amounts, and the three modalities and discounts keep their ids.
ALTER TABLE camp_season ADD COLUMN rates jsonb, ADD COLUMN discounts jsonb;

UPDATE camp_season SET
  rates = jsonb_build_array(
    jsonb_build_object('id', 'week', 'name', 'Semana', 'price', week_price, 'unit', 'days', 'days', 7),
    jsonb_build_object('id', 'fortnight', 'name', 'Quincena', 'price', fortnight_price, 'unit', 'days', 'days', 15),
    jsonb_build_object('id', 'month', 'name', 'Mes completo', 'price', month_price, 'unit', 'month')),
  discounts = jsonb_build_array(
    jsonb_build_object('id', 'member', 'name', 'Socio', 'kind', 'amount', 'value', member_discount_amount, 'condition', 'member'),
    jsonb_build_object('id', 'agreement', 'name', 'Convenio Colegio de Arquitectos', 'kind', 'percent', 'value', agreement_discount_percent, 'condition', 'none'),
    jsonb_build_object('id', 'cash', 'name', 'Pago en efectivo', 'kind', 'amount', 'value', cash_discount_amount, 'condition', 'cash'));

-- The checks between the old columns go with them.
ALTER TABLE camp_season
  DROP COLUMN week_price,
  DROP COLUMN fortnight_price,
  DROP COLUMN month_price,
  DROP COLUMN member_discount_amount,
  DROP COLUMN agreement_discount_percent,
  DROP COLUMN cash_discount_amount,
  ALTER COLUMN rates SET NOT NULL,
  ALTER COLUMN discounts SET NOT NULL,
  ADD CONSTRAINT camp_season_rates_check CHECK (jsonb_typeof(rates) = 'array' AND rates <> '[]'),
  ADD CONSTRAINT camp_season_discounts_check CHECK (jsonb_typeof(discounts) = 'array');

-- An enrollment keeps the name its modality had, so removing or renaming a price never changes an old record.
ALTER TABLE camp_enrollments DROP CONSTRAINT camp_enrollments_modality_check, ADD COLUMN modality_name text;
UPDATE camp_enrollments SET modality_name = CASE modality WHEN 'week' THEN 'Semana' WHEN 'fortnight' THEN 'Quincena' ELSE 'Mes completo' END;
ALTER TABLE camp_enrollments
  ALTER COLUMN modality_name SET NOT NULL,
  ADD CONSTRAINT camp_enrollments_modality_check CHECK (modality <> '' AND modality_name <> '');

-- The same for a charge, which also keeps the name of its discount. Which discounts need cash is now the season's.
ALTER TABLE camp_charges
  DROP CONSTRAINT camp_charges_modality_check,
  DROP CONSTRAINT camp_charges_discount_check,
  DROP CONSTRAINT camp_charges_check2,
  ADD COLUMN modality_name text,
  ADD COLUMN discount_name text;
UPDATE camp_charges SET
  modality_name = CASE modality WHEN 'week' THEN 'Semana' WHEN 'fortnight' THEN 'Quincena' ELSE 'Mes completo' END,
  discount_name = CASE discount WHEN 'member' THEN 'Socio' WHEN 'agreement' THEN 'Convenio Colegio de Arquitectos' WHEN 'cash' THEN 'Pago en efectivo' END;
ALTER TABLE camp_charges
  ALTER COLUMN modality_name SET NOT NULL,
  ADD CONSTRAINT camp_charges_modality_check CHECK (modality <> '' AND modality_name <> ''),
  ADD CONSTRAINT camp_charges_discount_check CHECK (discount <> '' AND (discount = 'none') = (discount_name IS NULL));
