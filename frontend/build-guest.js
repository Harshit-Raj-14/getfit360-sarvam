// Builds the web app in its guest version: data stays in the browser, and only the AI asks a
// server (server/src/try). Settings given here win over the .env files.
const { spawnSync } = require('child_process');

const KEPT_IN_BROWSER =
  'auth,profile,goals,foods,uploads,meals,mealPlans,weight,dashboard,water,exercise,community,shares,settings,reports,dietitian,chat';

const { status } = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', 'dist-guest', '--clear'], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1', EXPO_PUBLIC_API_URL: '/api/v1', EXPO_PUBLIC_MOCK: KEPT_IN_BROWSER, EXPO_PUBLIC_GUEST: '1', WEB_BASE_URL: '/app' },
});
process.exit(status ?? 1);
