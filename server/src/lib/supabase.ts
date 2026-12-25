import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from './env';

// Supabase is used for file Storage only. Table data goes through Drizzle (src/db) and
// sign-in is our own (src/auth).

/** Service-role client. The server is stateless: it never holds a Supabase session. */
export const supabaseAdmin: SupabaseClient = createClient(
  env.SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
);
