import { env, validateEnv } from './config/env.js';
import { connectDb, disconnectDb } from './config/db.js';
import { checkGeminiHealth } from './config/gemini.js';
import { createApp } from './app.js';
import { startInvestigationWorker, stopInvestigationWorker } from './services/job.service.js';
import { migratePendingClaimsToFinderReview } from './services/migrations.js';
import { logger } from './utils/logger.js';

async function main() {
  validateEnv();

  const app = createApp();
  // Bind HTTP port immediately so Vite proxy does not hit ECONNREFUSED while Atlas connects
  const server = app.listen(env.port, () => {
    logger.info(`RECLAIM X API listening on http://localhost:${env.port}`);
  });

  try {
    await connectDb();
    await migratePendingClaimsToFinderReview();
  } catch (err) {
    server.close();
    throw err;
  }

  startInvestigationWorker();

  // Run live Gemini probe in background so startup latency does not block API readiness
  if (env.geminiApiKey) {
    checkGeminiHealth({ liveProbe: true })
      .then((aiStatus) => {
        logger.info('Gemini startup check', {
          verified: aiStatus.verified,
          model: aiStatus.model,
          error: aiStatus.error,
        });
      })
      .catch(() => {});
  } else {
    logger.warn('GEMINI_API_KEY is not set; AI Vision/Gemini agents will report retryable failure until configured.');
  }

  const shutdown = async () => {
    logger.info('Shutting down RECLAIM X server...');
    stopInvestigationWorker();
    server.close(async () => {
      await disconnectDb();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
