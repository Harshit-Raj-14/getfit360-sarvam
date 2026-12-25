CREATE TABLE "daily_picks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"pick_date" date NOT NULL,
	"food_id" uuid NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_picks_kind_date_key" UNIQUE("kind","pick_date"),
	CONSTRAINT "daily_picks_kind_check" CHECK ("daily_picks"."kind" in ('meal', 'product'))
);
--> statement-breakpoint
CREATE TABLE "feature_flags" (
	"key" text PRIMARY KEY NOT NULL,
	"enabled" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "daily_picks" ADD CONSTRAINT "daily_picks_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Only the API reaches these tables.
alter table public.daily_picks enable row level security;
--> statement-breakpoint
alter table public.feature_flags enable row level security;
--> statement-breakpoint
revoke all on public.daily_picks, public.feature_flags from anon, authenticated;
