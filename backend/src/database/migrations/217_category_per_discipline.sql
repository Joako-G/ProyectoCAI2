-- Categories belong to a discipline, and a member holds one category per discipline (odd/tasks/discipline-categories.md).
-- Until now a category was the club's and a member held a single one, whatever the disciplines they did.
--
-- `member_categories.discipline_id` is NULL only for the categories loaded before this migration: nobody knows which
-- discipline they were meant for, so they are left as "no discipline" and are never offered. The service requires a
-- discipline on every create and update. No foreign key, like every other reference to a discipline.
--
-- Each discipline manages its own names, so "U13" may exist once in each. NULLS NOT DISTINCT keeps the names of the
-- categories with no discipline unique among themselves, as they were. That the active age ranges of one discipline do
-- not overlap is checked by the service, inside the table lock its writes already take.
ALTER TABLE member_categories ADD COLUMN discipline_id text CHECK (discipline_id <> '');
ALTER TABLE member_categories DROP CONSTRAINT member_categories_name_key_unique;
ALTER TABLE member_categories
  ADD CONSTRAINT member_categories_discipline_name_unique UNIQUE NULLS NOT DISTINCT (discipline_id, name_key);

-- `members.discipline_categories` maps a discipline id to the NAME of the category held in it, for the reasons migration
-- 210 gives for storing a name. A discipline with no entry has no category, which is allowed: none may cover the age yet.
-- Every member keeps the category they had, in each of their disciplines, and the old column goes.
ALTER TABLE members
  ADD COLUMN discipline_categories jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(discipline_categories) = 'object');
UPDATE members
   SET discipline_categories = (SELECT jsonb_object_agg(discipline, category) FROM unnest(discipline_ids) AS discipline)
 WHERE cardinality(discipline_ids) > 0;
ALTER TABLE members DROP COLUMN category;
