CREATE TYPE "public"."report_format_type" AS ENUM('image', 'pdf');--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "report" jsonb;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "report_format" "report_format_type" DEFAULT 'image' NOT NULL;