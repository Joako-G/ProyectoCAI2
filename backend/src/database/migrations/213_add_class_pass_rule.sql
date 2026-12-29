-- Enrolling by class in the last days of the month (owner, 2026-12-29): how many last days of the month offer it, and
-- the share of each class that belongs to the discipline. Both are parameters the club edits in Precios (RNF-13).
-- The price of a class is not here: it is an amount like the social fee, so it lives in each tariff, and a tariff
-- without it simply does not offer the option. An existing row takes the defaults and keeps every other setting.
ALTER TABLE pricing_config
  ADD COLUMN class_pass_rule jsonb NOT NULL DEFAULT '{"lastDays": 5, "disciplinePercent": 50}'::jsonb;
