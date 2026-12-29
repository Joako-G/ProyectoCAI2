-- `members.category` stops being one of four fixed names (odd/tasks/configuracion-categorias.md, T3). The categories
-- are rows the secretaries manage since migration 209, and the basketball federation renames and re-ranges them, so a
-- CHECK listing them would need a migration and a deploy for every change the federation sends.
--
-- What replaces it: the service checks the name against `member_categories` inside the same operation that saves the
-- member (`assertCategoryAssignable`), exactly as it already checks the disciplines. The column keeps `NOT NULL` and
-- the non-empty CHECK below, so a member still cannot be stored without a category.
--
-- No foreign key to `member_categories(name)` on purpose: a retired category keeps the members that hold it, and the
-- secretary may rename one, which an FK would either block or cascade. Neither is wanted; the members keep the name
-- they were saved with, and only a NEW assignment is checked against the table.
ALTER TABLE members DROP CONSTRAINT members_category_check;
ALTER TABLE members ADD CONSTRAINT members_category_not_blank CHECK (category <> '');
