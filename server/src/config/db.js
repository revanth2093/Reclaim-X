import mongoose from 'mongoose';
import dns from 'node:dns';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

let memoryServer = null;
let connectionPromise = null;
let dbStatus = {
  connected: false,
  mode: 'uninitialized',
  error: null,
};

export async function connectDb(overrideUri) {
  const targetUri = overrideUri !== undefined ? overrideUri : env.mongodbUri;
  mongoose.set('strictQuery', true);

  // Reuse the connection (and in-flight connection promise) across warm serverless invocations.
  if (mongoose.connection.readyState === 1) {
    dbStatus = { connected: true, mode: 'mongodb', error: null };
    return dbStatus;
  }
  if (connectionPromise) return connectionPromise;

  connectionPromise = (async () => {
    if (targetUri) {
      try {
        await mongoose.connect(targetUri, {
          serverSelectionTimeoutMS: 8000,
          maxPoolSize: env.mongoMaxPoolSize,
          minPoolSize: 0,
        });
        dbStatus = { connected: true, mode: 'mongodb', error: null };
        logger.info('Connected to MongoDB');
        return dbStatus;
      } catch (initialError) {
        let err = initialError;
        if (targetUri.startsWith('mongodb+srv://') && /querySrv/i.test(err.message)) {
          try {
            dns.setServers(['8.8.8.8', '1.1.1.1']);
            await mongoose.connect(targetUri, {
              serverSelectionTimeoutMS: 8000,
              maxPoolSize: env.mongoMaxPoolSize,
              minPoolSize: 0,
            });
            dbStatus = { connected: true, mode: 'mongodb', error: null };
            logger.info('Connected to MongoDB Atlas (using public DNS resolver for SRV)');
            return dbStatus;
          } catch (retryError) {
            err = retryError;
          }
        }
        if (!env.allowInMemoryDb) {
          dbStatus = { connected: false, mode: 'mongodb', error: err.message };
          throw new Error('MongoDB connection failed. Verify MONGODB_URI and the database network access settings.');
        }
        logger.warn('MongoDB unreachable; falling back to in-memory MongoDB because ALLOW_IN_MEMORY_DB=true', {
          reason: err.message,
        });
      }
    }

    const allowMem =
      env.allowInMemoryDb ||
      env.nodeEnv === 'test' ||
      process.env.ALLOW_IN_MEMORY_DB === 'true' ||
      process.env.NODE_ENV === 'test';

    if (allowMem) {
      const { MongoMemoryServer } = await import('mongodb-memory-server');
      memoryServer = await MongoMemoryServer.create();
      await mongoose.connect(memoryServer.getUri());
      dbStatus = { connected: true, mode: 'mongodb-memory-server', error: null };
      logger.info('Connected to local MongoMemoryServer');
      return dbStatus;
    }

    dbStatus = { connected: false, mode: targetUri ? 'mongodb' : 'unconfigured', error: null };
    throw new Error(targetUri ? 'No database connection available.' : 'MONGODB_URI is not configured.');
  })();

  try {
    return await connectionPromise;
  } finally {
    connectionPromise = null;
  }
}

export async function disconnectDb() {
  connectionPromise = null;
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
  dbStatus = { connected: false, mode: 'disconnected', error: null };
}

export function getGridFSBucket() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new Error('MongoDB must be connected before accessing media storage.');
  }
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'media' });
}

export function getDbStatus() {
  return {
    ...dbStatus,
    readyState: mongoose.connection.readyState,
  };
}
