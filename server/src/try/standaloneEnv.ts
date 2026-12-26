// Imported before anything else by the "Try it" server. It has no accounts and no database, so
// the settings the full server insists on are filled with values that lead nowhere. They are set
// before .env is read, which does not replace them: this server cannot reach the real database.
Object.assign(process.env, {
  DATABASE_URL: 'postgresql://none:none@localhost:1/none',
  SUPABASE_URL: 'https://none.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'none',
  AUTH_JWT_SECRET: 'not-used-by-the-try-it-server-at-all',
  LOG_BODIES: 'false',
});
