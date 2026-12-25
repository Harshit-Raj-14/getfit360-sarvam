ALTER TABLE "ai_analyses" ADD COLUMN "client_request_id" uuid;--> statement-breakpoint
ALTER TABLE "daily_picks" ADD COLUMN "video_url" text;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "steps" integer;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "elevation_gain_m" integer;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "medicine_reminder_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "medicine_reminder_style" "reminder_style_type" DEFAULT 'notification' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "medicines" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "reminder_snooze_min" smallint DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_analyses" ADD CONSTRAINT "ai_analyses_user_request_key" UNIQUE("user_id","client_request_id");