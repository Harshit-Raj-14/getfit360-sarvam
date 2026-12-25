-- Hand-written: an entry in the user's own words keeps those words, now in "activity".
UPDATE "exercise_logs" SET "activity" = left("name", 100)
WHERE "activity" IN ('manual', 'other') AND btrim("name") <> '' AND "name" NOT IN ('Calories burned', 'Something else');--> statement-breakpoint
ALTER TABLE "exercise_logs" DROP COLUMN "name";