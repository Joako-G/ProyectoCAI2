-- RN-05 of the model ("Si se inscribe despues del dia 15 paga media cuota") halves the whole monthly fee of a new
-- member, so the stored percentage now governs the social fee as well as each activity fee. The key "activityPercent"
-- named only one of them and would describe the rule wrongly from here on, so it becomes "feePercent".
-- Only the key is renamed; the percentage itself, the cutoff day and every other setting keep their stored values.
-- A row that already uses the new name is left untouched, so re-running this file changes nothing, and a database
-- whose pricing_config row was never created keeps reading the club defaults from the backend.
UPDATE pricing_config
   SET proration_rule = (proration_rule - 'activityPercent')
                        || jsonb_build_object('feePercent', proration_rule -> 'activityPercent')
 WHERE jsonb_exists(proration_rule, 'activityPercent');
