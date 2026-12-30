-- Deactivating a member ends what they owed: it is never collected, and it stays here for good. A secretary does it
-- ("Dar de baja"), or the daily check once the unpaid months reach the limit. `waiver` is NULL while the debt is owed:
-- {"on": date, "reason": text, "waivedBy": user id, "openedRecord": bool, "total": pesos, "lines": [receipt-like lines]}.
-- `openedRecord` says whether the deactivation itself opened the record, so undoing one made by mistake removes only what
-- it added. It is always read and written whole, like the lines of a payment.
--
-- `kept_active`: a secretary undid the deactivation of this record, so the daily check does not deactivate them again.
ALTER TABLE deregistrations
  ADD COLUMN waiver jsonb CHECK (waiver IS NULL OR jsonb_typeof(waiver) = 'object'),
  ADD COLUMN kept_active boolean NOT NULL DEFAULT false;
