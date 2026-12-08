const REDACT_KEYS = /password|secret|token|codeDigest|plaintext|pickupCode|privateEvidence|apiKey/i;

function sanitizeMeta(meta) {
  if (!meta || typeof meta !== 'object') return meta;
  const out = Array.isArray(meta) ? [] : {};
  for (const [k, v] of Object.entries(meta)) {
    if (REDACT_KEYS.test(k)) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object') {
      out[k] = sanitizeMeta(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export const logger = {
  info(msg, meta) {
    console.log(`[INFO] ${new Date().toISOString()} ${msg}`, meta ? JSON.stringify(sanitizeMeta(meta)) : '');
  },
  warn(msg, meta) {
    console.warn(`[WARN] ${new Date().toISOString()} ${msg}`, meta ? JSON.stringify(sanitizeMeta(meta)) : '');
  },
  error(msg, meta) {
    console.error(`[ERROR] ${new Date().toISOString()} ${msg}`, meta ? JSON.stringify(sanitizeMeta(meta)) : '');
  },
};
