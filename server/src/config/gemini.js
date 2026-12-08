import { GoogleGenAI } from '@google/genai';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

let client = null;
let lastHealth = {
  configured: Boolean(env.geminiApiKey),
  verified: false,
  model: env.geminiModel,
  embeddingModel: env.geminiEmbeddingModel,
  lastCheckedAt: null,
  error: env.geminiApiKey ? null : 'GEMINI_API_KEY is not configured in server/.env',
};

function isTestEnvironment() {
  return env.nodeEnv === 'test' || process.env.NODE_ENV === 'test';
}

export function getGeminiClient() {
  if (!env.geminiApiKey || isTestEnvironment()) return null;
  if (!client) {
    client = new GoogleGenAI({ apiKey: env.geminiApiKey });
  }
  return client;
}

export function getGeminiStatus() {
  return {
    configured: Boolean(env.geminiApiKey) && !isTestEnvironment(),
    verified: isTestEnvironment() ? false : lastHealth.verified,
    model: env.geminiModel,
    embeddingModel: env.geminiEmbeddingModel,
    lastCheckedAt: lastHealth.lastCheckedAt,
    error: lastHealth.error,
  };
}

export async function checkGeminiHealth({ liveProbe = false, signal } = {}) {
  if (!env.geminiApiKey || isTestEnvironment()) {
    lastHealth = {
      configured: false,
      verified: false,
      model: env.geminiModel,
      embeddingModel: env.geminiEmbeddingModel,
      lastCheckedAt: new Date().toISOString(),
      error: isTestEnvironment()
        ? 'Gemini calls are disabled in the test environment'
        : 'GEMINI_API_KEY is missing in server/.env',
    };
    return lastHealth;
  }

  if (!liveProbe && lastHealth.lastCheckedAt) {
    return lastHealth;
  }

  try {
    const ai = getGeminiClient();
    const res = await withTimeout(
      ai.models.generateContent({
        model: env.geminiModel,
        contents: 'Respond with valid JSON: {"ok":true}',
        config: {
          responseMimeType: 'application/json',
          temperature: 0,
          maxOutputTokens: 32,
          abortSignal: signal,
        },
      }),
      12000,
      'Gemini health probe timed out'
    );
    const text = res?.text || '';
    lastHealth = {
      configured: true,
      verified: Boolean(text),
      model: env.geminiModel,
      embeddingModel: env.geminiEmbeddingModel,
      lastCheckedAt: new Date().toISOString(),
      error: text ? null : 'Empty response from Gemini probe',
    };
  } catch (err) {
    logger.warn('Gemini health check failed', { error: err.message });
    lastHealth = {
      configured: true,
      verified: false,
      model: env.geminiModel,
      embeddingModel: env.geminiEmbeddingModel,
      lastCheckedAt: new Date().toISOString(),
      error: err.message,
    };
  }
  return lastHealth;
}

export async function generateStructuredJson({
  systemInstruction,
  contents,
  zodSchema,
  responseSchema,
  normalize,
  temperature = 0.15,
  timeoutMs = 25000,
}) {
  const ai = getGeminiClient();
  if (!ai) {
    const err = new Error('Gemini API key not configured');
    err.code = 'GEMINI_UNCONFIGURED';
    throw err;
  }

  let currentContents = Array.isArray(contents) ? [...contents] : contents;
  let lastValidationMsg = '';

  // Allow at most 1 retry if Gemini output fails Zod validation, feeding back exact schema errors
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const config = {
      systemInstruction,
      responseMimeType: 'application/json',
      temperature,
    };
    if (responseSchema) {
      config.responseSchema = responseSchema;
    }

    const response = await withTimeout(
      ai.models.generateContent({
        model: env.geminiModel,
        contents: currentContents,
        config,
      }),
      timeoutMs,
      'Gemini request timed out'
    );

    const rawText = response?.text;
    if (!rawText) {
      throw new Error('Gemini returned empty response');
    }

    let parsed;
    try {
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      parsed = JSON.parse(cleaned);
    } catch (err) {
      lastValidationMsg = `Invalid JSON syntax: ${err.message}`;
      if (attempt === 1 && Array.isArray(currentContents)) {
        currentContents = [
          ...currentContents,
          { role: 'model', parts: [{ text: rawText.slice(0, 1000) }] },
          {
            role: 'user',
            parts: [
              {
                text: `Your previous output failed JSON parsing (${lastValidationMsg}). Return strictly valid JSON matching the schema without fabricating missing evidence.`,
              },
            ],
          },
        ];
        continue;
      }
      throw new Error(`Gemini returned invalid JSON: ${err.message}`);
    }

    const normalized = typeof normalize === 'function' ? normalize(parsed) : parsed;

    if (!zodSchema) {
      return { data: normalized, model: env.geminiModel };
    }

    const validation = zodSchema.safeParse(normalized);
    if (validation.success) {
      return { data: validation.data, model: env.geminiModel };
    }

    lastValidationMsg = validation.error.issues
      .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
      .join('; ');

    if (attempt === 1 && Array.isArray(currentContents)) {
      logger.warn('Gemini response failed Zod validation; retrying once with feedback', {
        issues: lastValidationMsg,
      });
      currentContents = [
        ...currentContents,
        { role: 'model', parts: [{ text: rawText.slice(0, 1500) }] },
        {
          role: 'user',
          parts: [
            {
              text: `Schema validation failed: ${lastValidationMsg}. Fix ONLY the schema format/enum values using the already supplied evidence. Do not invent unseen details.`,
            },
          ],
        },
      ];
      continue;
    }

    throw new Error(`Gemini schema mismatch: ${lastValidationMsg}`);
  }

  throw new Error(`Gemini schema mismatch: ${lastValidationMsg}`);
}

export async function generateTextEmbedding(text) {
  const ai = getGeminiClient();
  if (!ai || !text || !text.trim()) {
    return null;
  }
  try {
    const res = await withTimeout(
      ai.models.embedContent({
        model: env.geminiEmbeddingModel,
        contents: text.slice(0, 2000),
      }),
      10000,
      'Embedding request timed out'
    );
    const values = res?.embeddings?.[0]?.values || res?.embedding?.values;
    if (Array.isArray(values) && values.length > 0) {
      return {
        model: env.geminiEmbeddingModel,
        dimensions: values.length,
        vector: values,
      };
    }
    return null;
  } catch (err) {
    logger.warn('Gemini embedding unavailable, falling back to labeled lexical baseline', {
      error: err.message,
    });
    return null;
  }
}

function withTimeout(promise, ms, message) {
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timeoutId));
}
