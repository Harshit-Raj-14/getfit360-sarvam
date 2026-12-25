// What every request carries (the signed-in user, the request id). Named here so that a build
// which starts from this file, as Vercel's does, still knows about it; tsc finds it by itself.
import type {} from './src/types/express';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import authRoutes from './src/auth/routes/authRoutes';
import { db } from './src/db/client';
import { profiles } from './src/db/schema';
import { env, isDev } from './src/lib/env';
import { errorHandler, notFoundHandler } from './src/lib/errors';
import { startJobs } from './src/lib/jobs';
import { httpLogger, logger } from './src/lib/logger';
import aiRoutes from './src/v1/routes/aiRoutes';
import chatRoutes from './src/v1/routes/chatRoutes';
import communityRoutes from './src/v1/routes/communityRoutes';
import dashboardRoutes from './src/v1/routes/dashboardRoutes';
import dietitianRoutes from './src/v1/routes/dietitianRoutes';
import referralRoutes from './src/v1/routes/referralRoutes';
import exerciseRoutes from './src/v1/routes/exerciseRoutes';
import fastRoutes from './src/v1/routes/fastRoutes';
import foodRoutes from './src/v1/routes/foodRoutes';
import goalRoutes from './src/v1/routes/goalRoutes';
import homeRoutes from './src/v1/routes/homeRoutes';
import mealPlanRoutes from './src/v1/routes/mealPlanRoutes';
import mealRoutes from './src/v1/routes/mealRoutes';
import panelRoutes from './src/v1/routes/panelRoutes';
import pickRoutes from './src/v1/routes/pickRoutes';
import profileRoutes from './src/v1/routes/profileRoutes';
import reportRoutes from './src/v1/routes/reportRoutes';
import { copyCodePage } from './src/auth/templates/copyCodePage';
import { privacyPolicy, privacyPolicyHtml } from './src/lib/privacyPolicy';
import { terms, termsHtml } from './src/lib/terms';
import { androidAssetLinks, appleAppSiteAssociation, joinPage } from './src/lib/joinPage';
import runRoutes from './src/v1/routes/runRoutes';
import settingsRoutes from './src/v1/routes/settingsRoutes';
import shareRoutes from './src/v1/routes/shareRoutes';
import uploadRoutes from './src/v1/routes/uploadRoutes';
import waterRoutes from './src/v1/routes/waterRoutes';
import weightRoutes from './src/v1/routes/weightRoutes';

const app = express();

// One proxy hop (load balancer / platform edge) so rate limiting sees the real client IP.
app.set('trust proxy', 1);
app.use(helmet());

const allowedOrigins = env.CORS_ORIGINS.split(',').map(o => o.trim()).filter(Boolean);
app.use(
  cors({
    // Native apps send no Origin header; browsers are restricted outside development.
    origin: (origin, callback) => {
      if (isDev || !origin || allowedOrigins.includes(origin)) return callback(null, true);
      callback(null, false);
    },
  }),
);

app.use(httpLogger);
// A meal photo is sent inside the analysis request, so that one route takes a bigger body.
app.use('/api/v1/ai/analyze', express.json({ limit: '4mb' }));
// A recording of up to 30 seconds.
app.use('/api/v1/ai/speech', express.json({ limit: '4mb' }));
// So is the picture of a community post.
app.use('/api/v1/community/posts', express.json({ limit: '4mb' }));
// A photo sent in for a food that has none.
app.use(/^\/api\/v1\/foods\/[^/]+\/photo$/, express.json({ limit: '4mb' }));
app.use(express.json({ limit: '100kb' }));

// What someone opening the server's address in a browser sees, in place of "not found".
// The version is written here by hand: change it together with the one in package.json.
const SERVER_VERSION = '1.0.0';
app.get('/', (_req, res) => {
  res.json({ message: 'Hello from the GetFit 360 API', version: SERVER_VERSION });
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// Where the "Copy code" button in a sign-in email leads. The code is in the part of the
// address after "#", which browsers do not send, so it never reaches this server.
app.get('/code', (_req, res) => {
  const page = copyCodePage();
  res.setHeader('Content-Security-Policy', page.csp);
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(page.html);
});

// Where a dietitian's referral link leads when it does not open the app: how to get the app
// and the code to enter. The two /.well-known files let those links open the app instead,
// once the app is built for this host (EXPO_PUBLIC_JOIN_HOST).
app.get('/join/:code', (req, res) => {
  const page = joinPage(req.params.code, { appStore: env.APP_STORE_URL, playStore: env.PLAY_STORE_URL });
  res.setHeader('Content-Security-Policy', page.csp);
  res.setHeader('Cache-Control', 'no-store');
  res.status(page.found ? 200 : 404).type('html').send(page.html);
});
app.get('/.well-known/apple-app-site-association', (_req, res) => {
  if (!env.APPLE_TEAM_ID) return void res.sendStatus(404);
  res.json(appleAppSiteAssociation(env.APPLE_TEAM_ID));
});
app.get('/.well-known/assetlinks.json', (_req, res) => {
  if (!env.ANDROID_SHA256_CERTS) return void res.sendStatus(404);
  res.json(androidAssetLinks(env.ANDROID_SHA256_CERTS));
});

// The privacy policy: a public page for the app stores, and the same text for the app's own screen.
app.get('/privacy', (_req, res) => {
  res.type('html').send(privacyPolicyHtml());
});
app.get('/api/v1/legal/privacy', (_req, res) => {
  res.json({ data: privacyPolicy() });
});
// The terms and conditions, the same two ways.
app.get('/terms', (_req, res) => {
  res.type('html').send(termsHtml());
});
app.get('/api/v1/legal/terms', (_req, res) => {
  res.json({ data: terms() });
});

app.get('/health/ready', async (_req, res) => {
  try {
    await db.select({ id: profiles.id }).from(profiles).limit(1);
    res.json({ status: 'ready' });
  } catch (err) {
    logger.error({ err }, 'Readiness check failed');
    res.status(503).json({ status: 'unavailable' });
  }
});

// Feature routers: one line each.
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/profile', profileRoutes);
app.use('/api/v1/goals', goalRoutes);
app.use('/api/v1/weight', weightRoutes);
app.use('/api/v1/foods', foodRoutes);
app.use('/api/v1/meals', mealRoutes);
app.use('/api/v1/meal-plans', mealPlanRoutes);
app.use('/api/v1/water', waterRoutes);
app.use('/api/v1/exercise', exerciseRoutes);
app.use('/api/v1/fasts', fastRoutes);
app.use('/api/v1/runs', runRoutes);
app.use('/api/v1/uploads', uploadRoutes);
app.use('/api/v1/settings', settingsRoutes);
app.use('/api/v1/shares', shareRoutes);
app.use('/api/v1/dietitian', dietitianRoutes);
app.use('/api/v1/referrals', referralRoutes);
app.use('/api/v1/chat', chatRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1/home', homeRoutes);
app.use('/api/v1/ai', aiRoutes);
app.use('/api/v1/reports', reportRoutes);
app.use('/api/v1/community', communityRoutes);
app.use('/api/v1/picks', pickRoutes);
app.use('/api/v1/panel', panelRoutes);

// The control panel: a few static files that talk to /api/v1/panel. Its pages load product
// photos from other hosts and Google's sign-in button, which opens a pop-up.
const GOOGLE_SIGN_IN = 'https://accounts.google.com/gsi/';
app.use(
  '/panel',
  (_req, res, next) => {
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "img-src 'self' https: data:",
        `script-src 'self' ${GOOGLE_SIGN_IN}client`,
        // Google's button sets styles on its own elements.
        `style-src 'self' 'unsafe-inline' ${GOOGLE_SIGN_IN}style`,
        `frame-src ${GOOGLE_SIGN_IN}`,
        `connect-src 'self' ${GOOGLE_SIGN_IN}`,
      ].join('; '),
    );
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    // Google's button checks the page's address; the default "no-referrer" would hide it.
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  },
  express.static(path.resolve(process.cwd(), 'panel')),
);

app.use(notFoundHandler);
app.use(errorHandler);

if (require.main === module) {
  // A failure nobody waited for (e.g. a slow query cancelled by the database's statement
  // timeout) is logged, not allowed to take the whole server down with it.
  process.on('unhandledRejection', err => {
    logger.error({ err }, 'Unhandled promise rejection');
  });
  startJobs();
  app.listen(env.PORT, () => {
    logger.info(`GetFit 360 API listening on port ${env.PORT} (${env.NODE_ENV})`);
  });
}

export default app;
