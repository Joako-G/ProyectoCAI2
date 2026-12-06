-- The club's prices (RF-23, RNF-13): one configuration, so a single row. Tariffs, surcharge tiers and the proration rule
-- are small lists and a rule that are always read and replaced as a whole, and their shape is checked in TypeScript
-- (pricing.ts), so they stay JSONB rather than becoming tables with their own constraints. Only the deregistration
-- threshold is a plain integer. An absent row means the club defaults: the repository answers them and the first
-- change inserts the row.
CREATE TABLE pricing_config (
  id                     boolean PRIMARY KEY DEFAULT true CHECK (id),
  tariffs                jsonb   NOT NULL,
  surcharge_tiers        jsonb   NOT NULL,
  proration_rule         jsonb   NOT NULL,
  deregistration_threshold integer NOT NULL CHECK (deregistration_threshold >= 1)
);
