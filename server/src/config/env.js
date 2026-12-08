import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '../..');

// Vercel injects Project Environment Variables into process.env. dotenv remains a local-only fallback.
dotenv.config({ path: path.join(serverRoot, '.env') });

function parseOrigins(...values) {
  const origins = new Set();
  for (const value of values) {
    for (const entry of String(value || '').split(',')) {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      try {
        origins.add(new URL(trimmed).origin);
      } catch {
        origins.add(trimmed.replace(/\/$/, ''));
      }
    }
  }
  return [...origins];
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 5000),
  mongodbUri: process.env.MONGODB_URI || '',
  mongoMaxPoolSize: Math.max(1, Number(process.env.MONGODB_MAX_POOL_SIZE || (process.env.VERCEL ? 5 : 10))),
  jwtSecret: process.env.JWT_SECRET || '',
  hmacSecret: process.env.HMAC_SECRET || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  geminiEmbeddingModel: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001',
  clientOrigins: parseOrigins(
    process.env.CORS_ORIGINS,
    process.env.CLIENT_ORIGIN,
    process.env.CLIENT_URL,
    process.env.FRONTEND_URL,
    process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5173'
  ),
  campusDefault: process.env.CAMPUS_DEFAULT || 'niat-main',
  allowInMemoryDb: process.env.ALLOW_IN_MEMORY_DB === 'true',
  cronSecret: process.env.CRON_SECRET || '',
  isServerless: process.env.VERCEL === '1' || process.env.VERCEL === 'true',
  serverRoot,
  privateUploadsDir: path.join(serverRoot, 'private-uploads'),
};

// Preserve the old single-origin property for callers that may import it.
env.clientOrigin = env.clientOrigins[0] || '';

export function validateEnv() {
  const errors = [];
  if (!env.jwtSecret || env.jwtSecret.length < 16) {
    errors.push('JWT_SECRET must be set (min 16 characters) in the deployment environment');
  }
  if (!env.hmacSecret || env.hmacSecret.length < 16) {
    errors.push('HMAC_SECRET must be set (min 16 characters) in the deployment environment');
  }
  if (!env.mongodbUri && !env.allowInMemoryDb) {
    errors.push('MONGODB_URI must be set in the deployment environment');
  }
  if (errors.length > 0) {
    const err = new Error(`Configuration error:\n- ${errors.join('\n- ')}`);
    err.code = 'ENV_INVALID';
    throw err;
  }
}
