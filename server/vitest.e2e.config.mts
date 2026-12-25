import { defineConfig } from 'vitest/config';

// End-to-end suite against the database in .env.
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.e2e.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    env: {
      LOG_LEVEL: 'silent',
      AUTH_RATE_LIMIT_MAX: '1000',
      AUTH_METHODS: 'google,apple,email,phone',
      OTP_SEND_RATE_LIMIT_MAX: '1000',
      // No real email or text message leaves the run: codes are written to the log instead.
      SMTP_HOST: '',
      SMS_PROVIDER: '',
      // Keeps real keys out of the run; the suite answers AI calls with a fake provider.
      ANTHROPIC_API_KEY: '',
      OPENAI_API_KEY: '',
      GEMINI_API_KEY: '',
    },
  },
});
