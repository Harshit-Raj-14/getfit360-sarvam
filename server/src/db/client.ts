import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env } from '../lib/env';
import * as schema from './schema';

// prepare: false keeps this working behind Supabase's transaction pooler.
// The connection is opened lazily, on the first query.
// On Vercel an instance sits paused between requests while the pooler drops connections it
// thinks are idle; a query sent down one of those waits until the function is killed (300 s).
// So idle connections are closed before the pooler does it, none is kept for long, and a
// connection that cannot be made fails quickly instead of hanging.
export const sqlClient = postgres(env.DATABASE_URL, {
  prepare: false,
  max: env.DATABASE_POOL_MAX,
  idle_timeout: 20,
  connect_timeout: 10,
  max_lifetime: 60 * 30,
});

/**
 * The only database handle. It connects as a privileged role, so RLS does not
 * apply: every query on user data must filter by the user's id.
 */
export const db = drizzle(sqlClient, { schema });

export type Db = typeof db;
/** The database handle or an open transaction: lets a service take part in a caller's transaction. */
export type Executor = Db | Parameters<Parameters<Db['transaction']>[0]>[0];
