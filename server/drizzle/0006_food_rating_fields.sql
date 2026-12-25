ALTER TABLE "foods" ADD COLUMN "saturated_fat_g" numeric(7, 2);--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "is_beverage" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "fruit_veg_pct" smallint;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "nutri_grade" text;