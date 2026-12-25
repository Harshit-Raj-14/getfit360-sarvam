CREATE TABLE "panel_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"panel_user_id" uuid,
	"actor" text,
	"action" text NOT NULL,
	"target" text,
	"detail" jsonb,
	"ip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "panel_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"role" text NOT NULL,
	"google_sub" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "panel_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "panel_audit" ADD CONSTRAINT "panel_audit_panel_user_id_panel_users_id_fk" FOREIGN KEY ("panel_user_id") REFERENCES "public"."panel_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "panel_audit_created_idx" ON "panel_audit" USING btree ("created_at");--> statement-breakpoint
-- Hand-written: keep Supabase's data API locked out of the new tables.
alter table public.panel_users enable row level security;
--> statement-breakpoint
alter table public.panel_audit enable row level security;
--> statement-breakpoint
revoke all on public.panel_users, public.panel_audit from anon, authenticated;
