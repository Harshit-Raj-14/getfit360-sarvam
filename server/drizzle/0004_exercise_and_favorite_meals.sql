CREATE TABLE "exercise_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"activity" text NOT NULL,
	"name" text NOT NULL,
	"intensity" text,
	"duration_min" integer,
	"steps" integer,
	"calories_kcal" numeric(8, 2) NOT NULL,
	"log_date" date NOT NULL,
	"logged_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "meal_logs" ADD COLUMN "is_favorite" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "exercise_logs" ADD CONSTRAINT "exercise_logs_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exercise_logs_user_date_idx" ON "exercise_logs" USING btree ("user_id","log_date");--> statement-breakpoint
-- Hand-written: keep Supabase's data API locked out of the new table.
alter table public.exercise_logs enable row level security;
--> statement-breakpoint
revoke all on public.exercise_logs from anon, authenticated;
