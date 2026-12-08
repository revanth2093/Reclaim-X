import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { connectDb, getDbStatus } from './config/db.js';
import { checkGeminiHealth, getGeminiStatus } from './config/gemini.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { logger } from './utils/logger.js';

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
  const allowedClientOrigins = env.clientOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (!allowedClientOrigins.includes('https://reclaim-x-client.vercel.app')) {
    allowedClientOrigins.push('https://reclaim-x-client.vercel.app');
  }

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-site' },
    })
  );
  app.use(
    cors({
      origin: allowedClientOrigins.length > 0 ? allowedClientOrigins : ['http://localhost:5173'],
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  app.use('/api', async (req, res, next) => {
    try {
      await connectDb();
    } catch (err) {
      logger.error('MongoDB initialization failed for API request');
      if (req.path === '/health') return next();
      return res.status(503).json({
        data: null,
        error: 'Backend database is initializing; please retry shortly.',
      });
    }

    if (req.path !== '/health' && !getDbStatus().connected) {
      return res.status(503).json({
        data: null,
        error: 'Backend database is initializing; please retry shortly.',
      });
    }
    return next();
  });

  app.get('/api/health', async (req, res) => {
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
        db,
        ai,
      },
      error: null,
    });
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

const app = createApp();
export default app;
