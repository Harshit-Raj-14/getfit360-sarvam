-- Reordered by hand so the names already stored are carried over before the old column goes.
ALTER TABLE "profiles" ADD COLUMN "first_name" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "last_name" text;--> statement-breakpoint
-- "Asha Rao Iyer" becomes first name "Asha", last name "Rao Iyer".
UPDATE "profiles" SET
  "first_name" = nullif(split_part(btrim("full_name"), ' ', 1), ''),
  "last_name" = nullif(btrim(substr(btrim("full_name"), length(split_part(btrim("full_name"), ' ', 1)) + 1)), '')
WHERE "full_name" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" drop column "full_name";--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "full_name" text GENERATED ALWAYS AS (nullif(btrim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), '')) STORED;
