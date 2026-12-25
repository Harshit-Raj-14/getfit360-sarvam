CREATE TABLE "panel_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Hand-written from here on.
-- Keep Supabase's data API locked out of the new table.
alter table public.panel_settings enable row level security;
--> statement-breakpoint
revoke all on public.panel_settings from anon, authenticated;
--> statement-breakpoint
-- The organisation word the sign-in page asks for. Changed afterwards in the panel (Team).
insert into public.panel_settings (key, value) values ('org_code', 'change-me') on conflict (key) do nothing;
--> statement-breakpoint
-- The first owners of the control panel. Everyone else is added by an owner, in the panel.
insert into public.panel_users (email, role) values
  ('owner1@example.com', 'owner'),
  ('owner2@example.com', 'owner')
on conflict (email) do update set role = 'owner', is_active = true;
