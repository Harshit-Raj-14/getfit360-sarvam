import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Drawing a report as a picture and a PDF takes over 5 s on a busy laptop.
    testTimeout: 30_000,
    // Dummy values: tests never reach the database or Supabase.
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      SUPABASE_URL: 'https://test-project.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
      AUTH_METHODS: 'google,email,phone',
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
      AUTH_JWT_SECRET: 'test-jwt-secret-test-jwt-secret-test-jwt-secret',
      GOOGLE_CLIENT_IDS: 'test-client-id.apps.googleusercontent.com',
    },
  },
});
