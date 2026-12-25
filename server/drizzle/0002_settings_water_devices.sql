CREATE TYPE "public"."device_platform_type" AS ENUM('ios', 'android');--> statement-breakpoint
CREATE TYPE "public"."reminder_style_type" AS ENUM('notification', 'alarm', 'fake_call');--> statement-breakpoint
CREATE TABLE "push_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"platform" "device_platform_type" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_tokens_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user_settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"water_goal_ml" integer DEFAULT 2500 NOT NULL,
	"water_reminder_enabled" boolean DEFAULT false NOT NULL,
	"water_reminder_interval_min" smallint DEFAULT 120 NOT NULL,
	"water_reminder_start" time DEFAULT '08:00' NOT NULL,
	"water_reminder_end" time DEFAULT '22:00' NOT NULL,
	"water_reminder_style" "reminder_style_type" DEFAULT 'notification' NOT NULL,
	"daily_report_email" boolean DEFAULT false NOT NULL,
	"daily_report_push" boolean DEFAULT true NOT NULL,
	"daily_report_time" time DEFAULT '21:00' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "water_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"amount_ml" integer NOT NULL,
	"log_date" date NOT NULL,
	"logged_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "onboarding_answers" jsonb;--> statement-breakpoint
ALTER TABLE "push_tokens" ADD CONSTRAINT "push_tokens_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "water_logs" ADD CONSTRAINT "water_logs_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "push_tokens_user_idx" ON "push_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "water_logs_user_date_idx" ON "water_logs" USING btree ("user_id","log_date");--> statement-breakpoint
-- Hand-written: keep Supabase's data API locked out of the new tables.
alter table public.user_settings enable row level security;
--> statement-breakpoint
alter table public.water_logs enable row level security;
--> statement-breakpoint
alter table public.push_tokens enable row level security;
--> statement-breakpoint
revoke all on public.user_settings, public.water_logs, public.push_tokens from anon, authenticated;
