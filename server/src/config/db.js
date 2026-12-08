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

  if (mongoose.connection.readyState === 1) {
    dbStatus = {
      connected: true,
      mode: dbStatus.mode === 'uninitialized' || dbStatus.mode === 'disconnected'
        ? 'mongodb'
        : dbStatus.mode,
      error: null,
    };
    return dbStatus;
  }
  if (connectionPromise) return connectionPromise;

  const pendingConnection = connectDbOnce(targetUri);
  connectionPromise = pendingConnection;
  try {
    return await pendingConnection;
  } finally {
    if (connectionPromise === pendingConnection) connectionPromise = null;
  }
}

async function connectDbOnce(targetUri) {
  if (targetUri) {
    try {
      await mongoose.connect(targetUri, {
        serverSelectionTimeoutMS: 8000,
      });
      dbStatus = { connected: true, mode: 'mongodb', error: null };
      logger.info('Connected to MongoDB');
      return dbStatus;
    } catch (err) {
      if (targetUri.startsWith('mongodb+srv://') && /querySrv/i.test(err.message)) {
        try {
          dns.setServers(['8.8.8.8', '1.1.1.1']);
          await mongoose.connect(targetUri, {
            serverSelectionTimeoutMS: 8000,
          });
          dbStatus = { connected: true, mode: 'mongodb', error: null };
          logger.info('Connected to MongoDB Atlas (using public DNS resolver for SRV)');
          return dbStatus;
        } catch (retryErr) {
          err = retryErr;
        }
      }
      if (!env.allowInMemoryDb || env.isVercel) {
        dbStatus = { connected: false, mode: 'mongodb', error: err.message };
        throw new Error(
          `MongoDB connection failed (${err.message}). Start MongoDB or verify MONGODB_URI in server/.env.`
        );
      }
      logger.warn('MongoDB unreachable; falling back to in-memory MongoDB because ALLOW_IN_MEMORY_DB=true', {
        reason: err.message,
      });
    }
  }

  const allowMem =
    !env.isVercel &&
    (env.allowInMemoryDb ||
      env.nodeEnv === 'test' ||
      process.env.ALLOW_IN_MEMORY_DB === 'true' ||
      process.env.NODE_ENV === 'test');

  if (allowMem) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create();
    const memUri = memoryServer.getUri();
    await mongoose.connect(memUri);
    dbStatus = { connected: true, mode: 'mongodb-memory-server', error: null };
    logger.info('Connected to local MongoMemoryServer');
    return dbStatus;
  }

  throw new Error('No database connection available.');
}

export async function disconnectDb() {
  if (connectionPromise) await connectionPromise.catch(() => {});
  const currentMemoryServer = memoryServer;
  memoryServer = null;
  try {
    await mongoose.disconnect();
  } finally {
    try {
      if (currentMemoryServer) await currentMemoryServer.stop();
    } finally {
      connectionPromise = null;
      dbStatus = { connected: false, mode: 'disconnected', error: null };
    }
  }
}

export function getDbStatus() {
  return {
    ...dbStatus,
    error: dbStatus.error ? 'MongoDB connection unavailable' : null,
    readyState: mongoose.connection.readyState,
  };
}
