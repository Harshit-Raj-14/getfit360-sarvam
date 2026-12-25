import { purgeOldAuthData } from '../auth/services/sessionService';
import { runDueDailyReports } from '../v1/services/reportService';
import { compactOldWater } from '../v1/services/waterService';
import { env } from './env';
import { logger } from './logger';

// Background work for always-on hosts. On serverless hosts set JOBS_IN_PROCESS=false
// and have a scheduler call POST /api/v1/reports/jobs/daily instead.

export function startJobs() {
  if (!env.JOBS_IN_PROCESS) return;

  let running = false;
  let lastPurge = 0;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const result = await runDueDailyReports();
      if (result.sent || result.failed) logger.info(result, 'Daily reports run');
      if (Date.now() - lastPurge > 24 * 60 * 60 * 1000) {
        lastPurge = Date.now();
        await purgeOldAuthData();
        await compactOldWater();
      }
    } catch (err) {
      logger.error({ err }, 'Background jobs run failed');
    } finally {
      running = false;
    }
  };

  setInterval(tick, env.JOBS_INTERVAL_SEC * 1000).unref();
  logger.info(`Background jobs running every ${env.JOBS_INTERVAL_SEC}s`);
}
