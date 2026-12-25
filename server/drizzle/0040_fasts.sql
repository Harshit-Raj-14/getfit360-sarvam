CREATE TYPE "public"."fast_kind" AS ENUM('full', 'nirjala', 'vrat', 'intermittent');--> statement-breakpoint
CREATE TABLE "fasts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "fast_kind" NOT NULL,
	"fast_date" date NOT NULL,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"target_hours" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fasts_target_hours_range" CHECK ("fasts"."target_hours" is null or "fasts"."target_hours" between 1 and 72),
	CONSTRAINT "fasts_ended_after_start" CHECK ("fasts"."ended_at" is null or "fasts"."started_at" is null or "fasts"."ended_at" >= "fasts"."started_at")
);
--> statement-breakpoint
ALTER TABLE "fasts" ADD CONSTRAINT "fasts_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fasts_user_date_key" ON "fasts" USING btree ("user_id","fast_date");