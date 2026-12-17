-- The birth date becomes optional while the club loads its real members (RN-01 of the relevamiento: "La fecha de
-- nacimiento es opcional segun Marta, pero Alejandra la pide"; RF-01 of the model lists it among the required fields,
-- and the owners resolved the conflict in favour of RN-01 so that members whose date nobody has can be loaded now).
-- A NULL says the date is unknown, which a placeholder date could never say: the members still missing it are
-- `SELECT ... WHERE birth_date IS NULL`, and the requirement can be restored once they are completed.
-- Nothing else changes: the rows that have a date keep it, and the age and category checks still run for them.
ALTER TABLE members ALTER COLUMN birth_date DROP NOT NULL;
