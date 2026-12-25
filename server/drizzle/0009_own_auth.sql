CREATE TYPE "public"."login_method_type" AS ENUM('email', 'phone', 'google', 'dev');--> statement-breakpoint
CREATE TYPE "public"."otp_channel_type" AS ENUM('email', 'phone');--> statement-breakpoint
CREATE TABLE "auth_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"session_id" uuid,
	"type" text NOT NULL,
	"method" text,
	"target" text,
	"ip" text,
	"user_agent" text,
	"detail" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "otp_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel" "otp_channel_type" NOT NULL,
	"target" text NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"consumed_at" timestamp with time zone,
	"ip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"method" "login_method_type" NOT NULL,
	"refresh_token_hash" text NOT NULL,
	"previous_token_hash" text,
	"ip" text,
	"last_ip" text,
	"user_agent" text,
	"platform" text,
	"device_model" text,
	"app_version" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text,
	"phone" text,
	"google_sub" text,
	"email_verified_at" timestamp with time zone,
	"phone_verified_at" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "profiles" DROP CONSTRAINT "profiles_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "auth_events" ADD CONSTRAINT "auth_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_events_user_idx" ON "auth_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "auth_events_target_idx" ON "auth_events" USING btree ("target","created_at");--> statement-breakpoint
CREATE INDEX "otp_codes_target_idx" ON "otp_codes" USING btree ("target","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_refresh_token_hash_key" ON "sessions" USING btree ("refresh_token_hash");--> statement-breakpoint
CREATE INDEX "sessions_previous_token_hash_idx" ON "sessions" USING btree ("previous_token_hash");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_key" ON "users" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "users_phone_key" ON "users" USING btree ("phone");--> statement-breakpoint
CREATE UNIQUE INDEX "users_google_sub_key" ON "users" USING btree ("google_sub");--> statement-breakpoint

-- Hand-written from here: things Drizzle's schema file does not describe.

-- 1. Sign-in moves from Supabase Auth to our own tables. Everyone who already has a
--    profile keeps their id, email and phone, and so keeps all their data. Supabase stores
--    phone numbers without the leading "+". The old signup trigger is no longer wanted:
--    the API creates the profile row together with the user.
do $$
begin
  if to_regclass('auth.users') is not null then
    insert into public.users (id, email, phone, email_verified_at, phone_verified_at, created_at)
    select
      u.id,
      nullif(lower(u.email), ''),
      case when nullif(u.phone, '') is null then null else '+' || ltrim(u.phone, '+') end,
      u.email_confirmed_at,
      u.phone_confirmed_at,
      u.created_at
    from auth.users u
    join public.profiles p on p.id = u.id;

    drop trigger if exists on_auth_user_created on auth.users;
  end if;
end
$$;
--> statement-breakpoint
drop function if exists public.handle_new_user();
--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_id_users_id_fk" FOREIGN KEY ("id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

-- 2. Same lock as every other table (see 0001): only the API reaches these.
alter table public.users enable row level security;
--> statement-breakpoint
alter table public.otp_codes enable row level security;
--> statement-breakpoint
alter table public.sessions enable row level security;
--> statement-breakpoint
alter table public.auth_events enable row level security;
--> statement-breakpoint
revoke all on public.users, public.otp_codes, public.sessions, public.auth_events from anon, authenticated;