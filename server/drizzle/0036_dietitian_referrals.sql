CREATE TABLE "dietitian_referral_codes" (
	"code" text PRIMARY KEY NOT NULL,
	"dietitian_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retired_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "dietitian_referrals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dietitian_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"code" text NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dietitian_referral_codes" ADD CONSTRAINT "dietitian_referral_codes_dietitian_id_profiles_id_fk" FOREIGN KEY ("dietitian_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dietitian_referrals" ADD CONSTRAINT "dietitian_referrals_dietitian_id_profiles_id_fk" FOREIGN KEY ("dietitian_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dietitian_referrals" ADD CONSTRAINT "dietitian_referrals_client_id_profiles_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dietitian_referral_codes_active_key" ON "dietitian_referral_codes" USING btree ("dietitian_id") WHERE "dietitian_referral_codes"."active";--> statement-breakpoint
CREATE INDEX "dietitian_referrals_dietitian_idx" ON "dietitian_referrals" USING btree ("dietitian_id","created_at");--> statement-breakpoint
CREATE INDEX "dietitian_referrals_client_idx" ON "dietitian_referrals" USING btree ("client_id");--> statement-breakpoint
-- Hand-written: keep Supabase's data API locked out of the new tables.
alter table public.dietitian_referral_codes enable row level security;
--> statement-breakpoint
alter table public.dietitian_referrals enable row level security;
--> statement-breakpoint
revoke all on public.dietitian_referral_codes, public.dietitian_referrals from anon, authenticated;
