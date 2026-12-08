import { createServer } from 'node:http';
import { env, validateEnv } from './config/env.js';
import { connectDb, disconnectDb } from './config/db.js';
import { checkGeminiHealth } from './config/gemini.js';
import { createApp } from './app.js';
import { startInvestigationWorker, stopInvestigationWorker } from './services/job.service.js';
import { migratePendingClaimsToFinderReview } from './services/migrations.js';
import { logger } from './utils/logger.js';

let httpServer;
let startupPromise;
let shutdownPromise;
let shutdownRequested = false;
let geminiHealthController;
let geminiHealthPromise;

function listen(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      server.on('error', (err) => {
        logger.error('HTTP server error', { error: err.message, code: err.code });
        process.exitCode = 1;
        shutdown('HTTP server error').catch((shutdownError) => {
          logger.error('HTTP server shutdown failed', { error: shutdownError.message });
        });
      });
      resolve();
    };

    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port);
  });
}

function closeHttpServer(server) {
  if (!server?.listening) return Promise.resolve();

  return new Promise((resolve, reject) => {
    let closeTimer;
    server.close((err) => {
      if (closeTimer) clearTimeout(closeTimer);
      if (err) reject(err);
      else resolve();
    });
    server.closeIdleConnections?.();
    closeTimer = setTimeout(() => {
      logger.warn('Closing remaining HTTP connections after the shutdown grace period.');
      server.closeAllConnections?.();
    }, 10000);
    closeTimer.unref?.();
  });
}

async function shutdown(signal) {
  if (shutdownPromise) return shutdownPromise;
  shutdownRequested = true;

  shutdownPromise = (async () => {
    logger.info(`Shutting down RECLAIM X server (${signal})...`);
    geminiHealthController?.abort();

    if (startupPromise) {
      await startupPromise.catch(() => {});
    }

    const cleanupResults = await Promise.allSettled([
      stopInvestigationWorker(),
      closeHttpServer(httpServer),
      geminiHealthPromise,
    ]);

    const cleanupErrors = cleanupResults
      .filter((result) => result.status === 'rejected')
      .map((result) => result.reason);
    try {
      await disconnectDb();
    } catch (err) {
      cleanupErrors.push(err);
    }

    if (cleanupErrors.length > 0) {
      for (const err of cleanupErrors) {
        logger.error('Server shutdown cleanup failed', { error: err.message });
      }
      process.exitCode = 1;
    }
    if (process.connected) process.disconnect();
  })();

  return shutdownPromise;
}

async function startServer() {
  validateEnv();

  httpServer = createServer(createApp());
  await listen(httpServer, env.port);
  const boundPort = httpServer.address()?.port;
  logger.info(`RECLAIM X API listening on http://localhost:${boundPort}`);

  if (shutdownRequested) return;
  await connectDb();
  if (shutdownRequested) return;
  await migratePendingClaimsToFinderReview();
  if (shutdownRequested) return;

  startInvestigationWorker();

  if (env.geminiApiKey) {
    geminiHealthController = new AbortController();
    geminiHealthPromise = checkGeminiHealth({
      liveProbe: true,
      signal: geminiHealthController.signal,
    }).then((aiStatus) => {
      logger.info('Gemini startup check', {
        verified: aiStatus.verified,
        model: aiStatus.model,
        error: aiStatus.error,
      });
    });
    geminiHealthPromise.catch((err) => {
      logger.error('Gemini startup check failed', { error: err.message });
    });
  } else {
    logger.warn('GEMINI_API_KEY is not set; AI Vision/Gemini agents will report retryable failure until configured.');
  }
}

process.once('SIGINT', () => {
  shutdown('SIGINT').catch((err) => {
    logger.error('Server shutdown failed', { error: err.message });
    process.exitCode = 1;
  });
});
process.once('SIGTERM', () => {
  shutdown('SIGTERM').catch((err) => {
    logger.error('Server shutdown failed', { error: err.message });
    process.exitCode = 1;
  });
});
if (process.send) {
  process.on('message', (message) => {
    if (message?.type === 'shutdown') {
      shutdown(message.reason || 'watch restart').catch((err) => {
        logger.error('Server shutdown failed', { error: err.message });
        process.exitCode = 1;
      });
    }
  });
}

startupPromise = startServer();
startupPromise.catch((err) => {
  if (err.code === 'EADDRINUSE') {
    logger.error(
      `Cannot start RECLAIM X: port ${env.port} is already in use. Only one backend instance can listen on port ${env.port}; stop the existing process before starting another.`
    );
  } else {
    logger.error('Failed to start RECLAIM X server', { error: err.message });
  }
  process.exitCode = 1;
  shutdown('startup failure').catch((shutdownError) => {
    logger.error('Server startup cleanup failed', { error: shutdownError.message });
    process.exitCode = 1;
  });
});
