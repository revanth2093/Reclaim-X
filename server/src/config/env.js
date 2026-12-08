import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(serverRoot, '.env') });

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 5000),
  mongodbUri: process.env.MONGODB_URI || '',
  jwtSecret: process.env.JWT_SECRET || '',
  hmacSecret: process.env.HMAC_SECRET || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  geminiEmbeddingModel: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  campusDefault: process.env.CAMPUS_DEFAULT || 'niat-main',
  allowInMemoryDb: process.env.ALLOW_IN_MEMORY_DB === 'true',
  isVercel: process.env.VERCEL === '1' || process.env.VERCEL === 'true',
  serverRoot,
  privateUploadsDir: path.join(serverRoot, 'private-uploads'),
};

export function validateEnv() {
  const errors = [];
  if (!env.jwtSecret || env.jwtSecret.length < 16) {
    errors.push('JWT_SECRET must be set (min 16 characters) in server/.env');
  }
  if (!env.hmacSecret || env.hmacSecret.length < 16) {
    errors.push('HMAC_SECRET must be set (min 16 characters) in server/.env');
  }
  if (!env.mongodbUri && !env.allowInMemoryDb) {
    errors.push('MONGODB_URI must be set in server/.env (or set ALLOW_IN_MEMORY_DB=true for local demo without MongoDB)');
  }
  if (errors.length > 0) {
    const err = new Error(`Configuration error:\n- ${errors.join('\n- ')}`);
    err.code = 'ENV_INVALID';
    throw err;
  }
}
