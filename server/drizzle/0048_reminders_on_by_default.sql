ALTER TABLE "user_settings" ALTER COLUMN "water_reminder_enabled" SET DEFAULT true;--> statement-breakpoint
ALTER TABLE "user_settings" ALTER COLUMN "water_reminder_interval_min" SET DEFAULT 300;--> statement-breakpoint
ALTER TABLE "user_settings" ALTER COLUMN "water_reminder_start" SET DEFAULT '09:00';--> statement-breakpoint
ALTER TABLE "user_settings" ALTER COLUMN "water_reminder_end" SET DEFAULT '19:00';--> statement-breakpoint
ALTER TABLE "user_settings" ALTER COLUMN "meal_reminder_enabled" SET DEFAULT true;