-- Hand-written migration: things Drizzle's schema file does not describe.

-- 1. A profile row is created for every new auth user (email OTP, phone OTP, Google).
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
--> statement-breakpoint
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
--> statement-breakpoint

-- 2. Fast food-name search.
create extension if not exists pg_trgm with schema extensions;
--> statement-breakpoint
create index foods_name_trgm_idx on public.foods using gin (name extensions.gin_trgm_ops);
--> statement-breakpoint

-- 3. Lock Supabase's auto-generated data API out of our tables. The Express API
--    (connecting through Drizzle) is the only way to this data, so RLS is enabled
--    with no policies and the API roles get no privileges.
alter table public.profiles enable row level security;
--> statement-breakpoint
alter table public.weight_logs enable row level security;
--> statement-breakpoint
alter table public.nutrition_goals enable row level security;
--> statement-breakpoint
alter table public.foods enable row level security;
--> statement-breakpoint
alter table public.favorite_foods enable row level security;
--> statement-breakpoint
alter table public.ai_analyses enable row level security;
--> statement-breakpoint
alter table public.meal_plans enable row level security;
--> statement-breakpoint
alter table public.meal_plan_items enable row level security;
--> statement-breakpoint
alter table public.user_meal_plans enable row level security;
--> statement-breakpoint
alter table public.meal_logs enable row level security;
--> statement-breakpoint
alter table public.meal_log_items enable row level security;
--> statement-breakpoint
revoke all on all tables in schema public from anon, authenticated;
--> statement-breakpoint
-- Tables added by later migrations start locked too.
alter default privileges in schema public revoke all on tables from anon, authenticated;
