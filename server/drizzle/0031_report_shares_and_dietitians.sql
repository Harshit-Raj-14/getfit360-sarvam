CREATE TABLE "dietitian_clients" (
	"dietitian_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dietitian_clients_dietitian_id_client_id_pk" PRIMARY KEY("dietitian_id","client_id")
);
--> statement-breakpoint
CREATE TABLE "dietitians" (
	"email" text PRIMARY KEY NOT NULL,
	"name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"from_user_id" uuid NOT NULL,
	"to_user_id" uuid NOT NULL,
	"report_date" date NOT NULL,
	"report" jsonb NOT NULL,
	"auto" boolean DEFAULT false NOT NULL,
	"seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_shares_once_key" UNIQUE("from_user_id","to_user_id","report_date")
);
--> statement-breakpoint
ALTER TABLE "dietitian_clients" ADD CONSTRAINT "dietitian_clients_dietitian_id_profiles_id_fk" FOREIGN KEY ("dietitian_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dietitian_clients" ADD CONSTRAINT "dietitian_clients_client_id_profiles_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_shares" ADD CONSTRAINT "report_shares_from_user_id_profiles_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_shares" ADD CONSTRAINT "report_shares_to_user_id_profiles_id_fk" FOREIGN KEY ("to_user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dietitian_clients_client_idx" ON "dietitian_clients" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "report_shares_to_idx" ON "report_shares" USING btree ("to_user_id","created_at");--> statement-breakpoint
CREATE INDEX "report_shares_from_idx" ON "report_shares" USING btree ("from_user_id","created_at");--> statement-breakpoint
-- Hand-written: keep Supabase's data API locked out of the new tables.
alter table public.report_shares enable row level security;
--> statement-breakpoint
alter table public.dietitians enable row level security;
--> statement-breakpoint
alter table public.dietitian_clients enable row level security;
--> statement-breakpoint
revoke all on public.report_shares, public.dietitians, public.dietitian_clients from anon, authenticated;
