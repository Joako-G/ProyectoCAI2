-- The summer camp season and its tariffs (RNF-13): one current season, so a single row, like pricing_config. An absent row
-- means the default season: the repository answers it and the first change inserts the row. Amounts are whole pesos.
CREATE TABLE camp_season (
  id                         boolean PRIMARY KEY DEFAULT true CHECK (id),
  start_date                 date    NOT NULL,
  end_date                   date    NOT NULL,
  fortnight_price            bigint  NOT NULL CHECK (fortnight_price > 0),
  month_price                bigint  NOT NULL CHECK (month_price > 0),
  member_discount_amount     bigint  NOT NULL CHECK (member_discount_amount > 0),
  agreement_discount_percent integer NOT NULL CHECK (agreement_discount_percent BETWEEN 1 AND 100),
  cash_discount_amount       bigint  NOT NULL CHECK (cash_discount_amount > 0),
  CHECK (end_date > start_date),
  CHECK (member_discount_amount < LEAST(fortnight_price, month_price)),
  CHECK (cash_discount_amount < LEAST(fortnight_price, month_price))
);
