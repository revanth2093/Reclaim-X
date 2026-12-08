import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { connectDb, getDbStatus } from './config/db.js';
import { checkGeminiHealth, getGeminiStatus } from './config/gemini.js';
import { processPendingJobsOnce } from './services/job.service.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';

import authRoutes from './routes/auth.routes.js';
import reportRoutes from './routes/reports.routes.js';
import investigationRoutes from './routes/investigations.routes.js';
import claimRoutes from './routes/claims.routes.js';
import notificationRoutes from './routes/notifications.routes.js';
import adminRoutes from './routes/admin.routes.js';
import recoveryRoutes from './routes/recovery.routes.js';
import mediaRoutes from './routes/media.routes.js';

export function createApp() {
  const app = express();

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-site' },
    })
  );
  app.use(
    cors({
      origin(origin, callback) {
        // Requests without an Origin header (e.g. health checks and cron) are not browser CORS requests.
        if (!origin || env.clientOrigins.includes(origin)) return callback(null, true);
        return callback(new Error('Origin is not allowed by CORS'));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Vercel instances are ephemeral: open/reuse the Mongo connection for each warm instance
  // before touching any persistent API state. Health remains available when Mongo is down.
  app.use('/api', async (req, res, next) => {
    if (req.path === '/health') return next();
    try {
      await connectDb();
      return next();
    } catch {
      return res.status(503).json({
        data: null,
        error: 'Backend database is temporarily unavailable; please retry shortly.',
      });
    }
  });

  app.get('/api/health', async (req, res) => {
    try {
      await connectDb();
    } catch {
      // Report readiness below without returning connection details or credentials.
    }
    const liveProbe = req.query.live === '1';
    const ai = liveProbe ? await checkGeminiHealth({ liveProbe: true }) : getGeminiStatus();
    const db = getDbStatus();
    const ready = Boolean(db.connected);
    return res.status(ready ? 200 : 503).json({
      data: {
        status: ready ? 'ok' : 'starting',
        ready,
        timeUtc: new Date().toISOString(),
        campusDefault: env.campusDefault,
        db: { ...db, error: ready || !db.error ? null : 'Database connection unavailable' },
        ai,
      },
      error: null,
    });
  });

  // Vercel Cron invokes this endpoint with Authorization: Bearer <CRON_SECRET>.
  // Job progress, revisions and leases are stored in MongoDB, so cold starts do not lose work.
  app.get('/api/jobs/process', async (req, res, next) => {
    if (!env.cronSecret) {
      return res.status(503).json({ data: null, error: 'Job processing is not configured.' });
    }
    const authorization = req.get('authorization') || '';
    if (authorization !== `Bearer ${env.cronSecret}`) {
      return res.status(401).json({ data: null, error: 'Unauthorized.' });
    }
    try {
      const processed = await processPendingJobsOnce();
      return res.json({ data: { processed }, error: null });
    } catch (err) {
      return next(err);
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/investigations', investigationRoutes);
  app.use('/api/claims', claimRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/recovery', recoveryRoutes);
  app.use('/api/media', mediaRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

// Vercel's Express runtime requires a callable default export. Keep the factory named
// export for tests and the standalone development server.
const app = createApp();
export default app;
