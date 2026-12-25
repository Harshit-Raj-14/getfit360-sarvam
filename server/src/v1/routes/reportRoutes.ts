import { timingSafeEqual } from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { env } from '../../lib/env';
import { AppError } from '../../lib/errors';
import { parse } from '../../lib/validation';
import { day } from '../schemas';
import { buildDailyReport, buildReportFile, runDueDailyReports, sendDailyReport } from '../services/reportService';
import { compactOldWater } from '../services/waterService';

const router = Router();

// For hosts without a long-running process: a scheduler calls this every few
// minutes with the JOB_SECRET header. Always-on hosts use the in-process timer instead.
router.post('/jobs/daily', async (req, res) => {
  const given = Buffer.from(String(req.headers['x-job-secret'] ?? ''));
  const expected = Buffer.from(env.JOB_SECRET ?? '');
  if (expected.length === 0 || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new AppError(404, 'NOT_FOUND', 'Route POST /jobs/daily not found');
  }
  const reports = await runDueDailyReports();
  // Housekeeping rides along: cheap, and does nothing when there is nothing to fold.
  const waterDaysFolded = await compactOldWater();
  res.json({ data: { ...reports, waterDaysFolded } });
});

router.use(requireAuth());

// The end-of-day summary for the in-app report screen.
router.get('/daily', async (req, res) => {
  const { date } = parse(z.object({ date: day.optional() }), req.query);
  res.json({ data: await buildDailyReport(authContext(req).user.id, date) });
});

// The report as a file to keep or send on: a picture or a PDF, drawn when it is asked for.
router.get('/daily/file', async (req, res) => {
  const { date, format, encoding } = parse(
    z.object({ date: day.optional(), format: z.enum(['image', 'pdf']).default('image'), encoding: z.enum(['binary', 'base64']).default('binary') }),
    req.query,
  );
  const file = await buildReportFile(authContext(req).user.id, format, date);
  // The phone app asks for Base64 in the usual JSON; a browser gets the file itself.
  if (encoding === 'base64') {
    res.json({ data: { filename: file.filename, contentType: file.contentType, base64: file.data.toString('base64') } });
    return;
  }
  res
    .status(200)
    .set({
      'Content-Type': file.contentType,
      'Content-Disposition': `attachment; filename="${file.filename}"`,
      'Cache-Control': 'private, no-store',
    })
    .send(file.data);
});

// "Send it to me now": from the settings screen (today) or the share screen (any day).
router.post('/daily/send', async (req, res) => {
  const { date, ...channels } = parse(
    z.object({ email: z.boolean().default(true), push: z.boolean().default(true), date: day.optional() }),
    req.body,
  );
  const { sent } = await sendDailyReport(authContext(req).user.id, channels, date);
  res.json({ data: { sent } });
});

export default router;
