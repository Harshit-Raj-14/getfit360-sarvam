-- Finds a food by its exact name, whatever the letter case, without reading the whole table:
-- used when a food typed by a user is looked for before the AI is asked to describe it.
-- Checked on 60,000 foods: the look-up went from reading every row to reading one.
-- Safe to run more than once.
CREATE INDEX IF NOT EXISTS "foods_name_lower_idx" ON "foods" USING btree (lower("name"));
