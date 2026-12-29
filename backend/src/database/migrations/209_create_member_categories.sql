-- The club's member categories, editable by the secretaries (odd/tasks/configuracion-categorias.md). Until now the
-- four categories were a TypeScript union mirrored in the frontend and pinned by a CHECK on `members.category`; the
-- basketball federation changes them on its own schedule, so they become rows the secretaries manage.
--
-- `seq` only keeps the order they were created in; `sort_order` is the order the secretary wants them listed and
-- offered in. Names are unique ignoring case and accents, inactive categories included, the same way disciplines do
-- it: `name_key` holds the folded name under a UNIQUE constraint.
--
-- `max_age` NULL means no upper bound (the shape the retired `Mayor 18+` had). Ranges MAY overlap: the retired rule
-- had `Mayor` from 18 and `Vitalicia` from 65 covering the same ages on purpose, and the federation may well send
-- another pair like it, so nothing here forces a clean partition.
--
-- NO SEED ROW, by the owner's decision of 2026-12-20: the table ships empty and the secretary loads whatever the
-- federation sends. A member cannot be created until at least one category exists.
--
-- No foreign key from `members.category`: it stores the category NAME, and a category is retired by going inactive,
-- never deleted, so the two never need to be joined to stay consistent.
CREATE TABLE member_categories (
  seq            bigint  GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id             text    NOT NULL UNIQUE CHECK (id <> ''),
  name           text    NOT NULL CHECK (name <> ''),
  name_key       text    NOT NULL,
  min_age        integer NOT NULL CHECK (min_age >= 0),
  max_age        integer CHECK (max_age >= 0),
  sort_order     integer NOT NULL,
  status         text    NOT NULL CHECK (status IN ('active', 'inactive')),
  created_at     text,
  deactivated_at date,
  CONSTRAINT member_categories_name_key_unique UNIQUE (name_key),
  CONSTRAINT member_categories_range CHECK (max_age IS NULL OR max_age >= min_age)
);
