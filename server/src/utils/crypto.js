import crypto from 'node:crypto';
import { env } from '../config/env.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generatePickupCode(length = 8) {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function normalizePickupCode(code) {
  return String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function hashPickupCode(plainCode) {
  const normalized = normalizePickupCode(plainCode);
  return crypto
    .createHmac('sha256', env.hmacSecret)
    .update(normalized)
    .digest('hex');
}

export function verifyPickupCodeDigest(plainCode, expectedDigest) {
  if (!expectedDigest) return false;
  const actual = hashPickupCode(plainCode);
  const aBuf = Buffer.from(actual, 'hex');
  const bBuf = Buffer.from(expectedDigest, 'hex');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function generateRunToken() {
  return crypto.randomBytes(16).toString('hex');
}

export function sha256Short(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex').slice(0, 16);
}
