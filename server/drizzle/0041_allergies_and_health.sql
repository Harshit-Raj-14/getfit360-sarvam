ALTER TABLE "foods" ADD COLUMN "allergens" text[];--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "allergies" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "health_conditions" jsonb DEFAULT '{}'::jsonb NOT NULL;