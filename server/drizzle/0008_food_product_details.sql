ALTER TABLE "foods" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "nova_group" smallint;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "additives" text[];--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "ingredients" text;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "details_checked_at" timestamp with time zone;