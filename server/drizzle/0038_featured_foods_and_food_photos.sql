CREATE TABLE "food_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"food_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"image_path" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "food_photos_status_check" CHECK ("food_photos"."status" in ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "is_featured" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "food_photos" ADD CONSTRAINT "food_photos_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_photos" ADD CONSTRAINT "food_photos_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "food_photos_user_created_idx" ON "food_photos" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "food_photos_food_idx" ON "food_photos" USING btree ("food_id");--> statement-breakpoint
CREATE INDEX "foods_featured_rating_idx" ON "foods" USING btree ("is_featured","rating_score");--> statement-breakpoint
-- Hand-written: keep Supabase's data API locked out of the new table.
alter table public.food_photos enable row level security;
--> statement-breakpoint
revoke all on public.food_photos from anon, authenticated;
