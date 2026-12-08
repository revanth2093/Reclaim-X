import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { generateStructuredJson, generateTextEmbedding } from '../config/gemini.js';
import { AGENT_PROMPTS } from './prompts/agentPrompts.js';
import {
  normalizeVisionPayload,
  visionOutputSchema,
  visionResponseSchema,
} from '../schemas/agent.schema.js';
import { tokenize } from '../utils/similarity.js';

export async function runVisionAgent(report) {
  const attempts = (report.analysisStatus?.attempts || 0) + 1;
  const parts = [];

  // Load up to 2 private images from private-uploads
  for (const img of (report.imageRefs || []).slice(0, 2)) {
    const filePath = path.resolve(env.privateUploadsDir, path.basename(img.filename));
    try {
      const bytes = await fs.readFile(filePath);
      parts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: bytes.toString('base64'),
        },
      });
    } catch {
      // Ignore missing file on disk gracefully
    }
  }

  const userPromptText = `Analyze the following item report.
<untrusted_evidence>
Report Type: ${report.type}
Reported Category: ${report.category}
Title: ${report.title}
Description: ${report.description}
Location: ${report.location}
User-supplied Brand: ${report.publicAttributes?.brand || 'unknown'}
User-supplied Model: ${report.publicAttributes?.model || 'unknown'}
User-supplied Color: ${report.publicAttributes?.primaryColor || 'unknown'}
</untrusted_evidence>
Extract verifiable attributes and provenance.`;

  parts.push({ text: userPromptText });

  try {
    const { data, model } = await generateStructuredJson({
      systemInstruction: AGENT_PROMPTS.vision,
      contents: [{ role: 'user', parts }],
      zodSchema: visionOutputSchema,
      responseSchema: visionResponseSchema,
      normalize: normalizeVisionPayload,
      temperature: 0.1,
    });

    const embeddingText = [
      data.category,
      data.brand !== 'unknown' ? data.brand : '',
      data.model !== 'unknown' ? data.model : '',
      data.primaryColor !== 'unknown' ? data.primaryColor : '',
      data.shape !== 'unknown' ? data.shape : '',
      ...(data.distinguishingMarks || []),
      ...(data.extractedTags || []),
      report.title,
      report.description,
    ]
      .filter(Boolean)
      .join(' ');

    const embedding = await generateTextEmbedding(embeddingText);

    return {
      ok: true,
      source: 'gemini',
      model,
      attributes: {
        brand: data.brand || report.publicAttributes?.brand || 'unknown',
        model: data.model || report.publicAttributes?.model || 'unknown',
        primaryColor: data.primaryColor || report.publicAttributes?.primaryColor || 'unknown',
        secondaryColor: data.secondaryColor || 'unknown',
        shape: data.shape || 'unknown',
        distinguishingMarks: data.distinguishingMarks || [],
        ocrText: data.ocrText || '',
        extractedTags: data.extractedTags || [],
        unknownFields: data.unknownFields || [],
        confidence: data.confidence || 'medium',
        provenance: data.provenance || {},
      },
      category: report.category === 'unknown' ? data.category : report.category,
      embedding,
      safeSummary: data.safeSummary,
      attempts,
      error: null,
    };
  } catch (err) {
    // Do NOT fabricate AI output! Preserve only user-reported tags and surface retryable failure.
    const fallbackTags = tokenize(`${report.title} ${report.description}`).slice(0, 10);
    return {
      ok: false,
      source: 'user-only',
      model: null,
      attributes: {
        brand: report.publicAttributes?.brand || 'unknown',
        model: report.publicAttributes?.model || 'unknown',
        primaryColor: report.publicAttributes?.primaryColor || 'unknown',
        secondaryColor: report.publicAttributes?.secondaryColor || 'unknown',
        shape: report.publicAttributes?.shape || 'unknown',
        distinguishingMarks: report.publicAttributes?.distinguishingMarks || [],
        ocrText: '',
        extractedTags: fallbackTags,
        unknownFields: ['visual_inspection_pending_ai'],
        provenance: {
          title: 'user_reported',
          description: 'user_reported',
          ai_vision: 'unknown',
        },
      },
      category: report.category,
      embedding: null,
      safeSummary: `Vision AI unavailable (${err.message}). Preserved user-reported attributes only; retry available.`,
      attempts,
      error: err.message,
    };
  }
}
