CREATE TABLE "system_properties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"environment" text DEFAULT 'all' NOT NULL,
	"value" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"note" text,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "system_properties_key_env_key" UNIQUE("key","environment")
);
--> statement-breakpoint
-- Read and written by the server only.
alter table public.system_properties enable row level security;--> statement-breakpoint
revoke all on public.system_properties from anon, authenticated;
