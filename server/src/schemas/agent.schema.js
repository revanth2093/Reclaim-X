import { z } from 'zod';
import { Type } from '@google/genai';

// Single Source of Truth for canonical enums
export const REPORT_CATEGORIES = [
  'electronics',
  'accessories',
  'bags',
  'documents',
  'keys',
  'wearables',
  'books',
  'other',
  'unknown',
];

export const EVIDENCE_SOURCES = ['observed', 'user_reported', 'inferred', 'unknown'];
export const CONFIDENCE_LEVELS = ['low', 'medium', 'high'];
export const INVESTIGATION_ACTIONS = [
  'ASK_OWNER',
  'ASK_FINDER',
  'WAIT',
  'REQUEST_REVIEW',
  'ESCALATE',
];
export const VERIFICATION_STATUSES = ['SUPPORTED', 'CONTRADICTED', 'INSUFFICIENT'];
export const VERDICT_VALUES = ['SUPPORTED', 'CONTRADICTED', 'UNKNOWN'];
export const RELIABILITY_VALUES = ['HIGH', 'MEDIUM', 'LOW'];
export const ARBITRATION_RECOMMENDATIONS = [
  'REVIEW',
  'HOLD',
  'ELIGIBLE_FOR_STAFF_REVIEW',
];

const PROVENANCE_FIELDS = [
  'category',
  'brand',
  'model',
  'primaryColor',
  'secondaryColor',
  'shape',
  'distinguishingMarks',
  'ocrText',
];

// --- Zod Schemas (authoritative validation before MongoDB persistence) ---

const provenanceEntrySchema = z.enum(EVIDENCE_SOURCES).default('unknown');

export const visionOutputSchema = z.object({
  category: z.enum(REPORT_CATEGORIES),
  brand: z.string().default('unknown'),
  model: z.string().default('unknown'),
  primaryColor: z.string().default('unknown'),
  secondaryColor: z.string().default('unknown'),
  shape: z.string().default('unknown'),
  distinguishingMarks: z.array(z.string()).default([]),
  ocrText: z.string().default(''),
  extractedTags: z.array(z.string()).default([]),
  unknownFields: z.array(z.string()).default([]),
  confidence: z.enum(CONFIDENCE_LEVELS).default('medium'),
  provenance: z.record(z.enum(EVIDENCE_SOURCES)).default({}),
  safeSummary: z.string().max(400),
});

export const investigationActionSchema = z.object({
  action: z.enum(INVESTIGATION_ACTIONS),
  featureKey: z.string().default('distinguishing_mark'),
  questionText: z.string().max(320).default(''),
  targetReportId: z.string().optional(),
  evidenceRefs: z.array(z.string()).default([]),
  safeSummary: z.string().max(400),
  uncertainties: z.array(z.string()).default([]),
});

export const criticOutputSchema = z.object({
  action: z.enum(INVESTIGATION_ACTIONS),
  supportNotes: z.array(z.string()).default([]),
  contradictions: z.array(z.string()).default([]),
  absentInformation: z.array(z.string()).default([]),
  evidenceRefs: z.array(z.string()).default([]),
  safeSummary: z.string().max(400),
  uncertainties: z.array(z.string()).default([]),
});

export const verificationOutputSchema = z.object({
  overallStatus: z.enum(VERIFICATION_STATUSES),
  items: z
    .array(
      z.object({
        claimField: z.string(),
        verdict: z.enum(VERDICT_VALUES),
        reliability: z.enum(RELIABILITY_VALUES).default('MEDIUM'),
        safeNote: z.string().max(240),
      })
    )
    .default([]),
  evidenceRefs: z.array(z.string()).default([]),
  safeSummary: z.string().max(400),
  uncertainties: z.array(z.string()).default([]),
});

export const arbitrationOutputSchema = z.object({
  recommendation: z.enum(ARBITRATION_RECOMMENDATIONS),
  evidenceRefs: z.array(z.string()).default([]),
  safeSummary: z.string().max(400),
  uncertainties: z.array(z.string()).default([]),
});

// --- @google/genai Structured Output Response Schemas (derived from same constants) ---

const provenanceProperties = Object.fromEntries(
  PROVENANCE_FIELDS.map((field) => [
    field,
    { type: Type.STRING, enum: EVIDENCE_SOURCES },
  ])
);

export const visionResponseSchema = {
  type: Type.OBJECT,
  properties: {
    category: { type: Type.STRING, enum: REPORT_CATEGORIES },
    brand: { type: Type.STRING },
    model: { type: Type.STRING },
    primaryColor: { type: Type.STRING },
    secondaryColor: { type: Type.STRING },
    shape: { type: Type.STRING },
    distinguishingMarks: { type: Type.ARRAY, items: { type: Type.STRING } },
    ocrText: { type: Type.STRING },
    extractedTags: { type: Type.ARRAY, items: { type: Type.STRING } },
    unknownFields: { type: Type.ARRAY, items: { type: Type.STRING } },
    confidence: { type: Type.STRING, enum: CONFIDENCE_LEVELS },
    provenance: {
      type: Type.OBJECT,
      properties: provenanceProperties,
      required: PROVENANCE_FIELDS,
    },
    safeSummary: { type: Type.STRING },
  },
  required: [
    'category',
    'brand',
    'model',
    'primaryColor',
    'secondaryColor',
    'shape',
    'distinguishingMarks',
    'ocrText',
    'extractedTags',
    'unknownFields',
    'confidence',
    'provenance',
    'safeSummary',
  ],
};

export const investigationResponseSchema = {
  type: Type.OBJECT,
  properties: {
    action: { type: Type.STRING, enum: INVESTIGATION_ACTIONS },
    featureKey: { type: Type.STRING },
    questionText: { type: Type.STRING },
    targetReportId: { type: Type.STRING },
    evidenceRefs: { type: Type.ARRAY, items: { type: Type.STRING } },
    safeSummary: { type: Type.STRING },
    uncertainties: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['action', 'featureKey', 'questionText', 'evidenceRefs', 'safeSummary', 'uncertainties'],
};

export const criticResponseSchema = {
  type: Type.OBJECT,
  properties: {
    action: { type: Type.STRING, enum: INVESTIGATION_ACTIONS },
    supportNotes: { type: Type.ARRAY, items: { type: Type.STRING } },
    contradictions: { type: Type.ARRAY, items: { type: Type.STRING } },
    absentInformation: { type: Type.ARRAY, items: { type: Type.STRING } },
    evidenceRefs: { type: Type.ARRAY, items: { type: Type.STRING } },
    safeSummary: { type: Type.STRING },
    uncertainties: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: [
    'action',
    'supportNotes',
    'contradictions',
    'absentInformation',
    'evidenceRefs',
    'safeSummary',
    'uncertainties',
  ],
};

export const verificationResponseSchema = {
  type: Type.OBJECT,
  properties: {
    overallStatus: { type: Type.STRING, enum: VERIFICATION_STATUSES },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          claimField: { type: Type.STRING },
          verdict: { type: Type.STRING, enum: VERDICT_VALUES },
          reliability: { type: Type.STRING, enum: RELIABILITY_VALUES },
          safeNote: { type: Type.STRING },
        },
        required: ['claimField', 'verdict', 'reliability', 'safeNote'],
      },
    },
    evidenceRefs: { type: Type.ARRAY, items: { type: Type.STRING } },
    safeSummary: { type: Type.STRING },
    uncertainties: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['overallStatus', 'items', 'evidenceRefs', 'safeSummary', 'uncertainties'],
};

export const arbitrationResponseSchema = {
  type: Type.OBJECT,
  properties: {
    recommendation: { type: Type.STRING, enum: ARBITRATION_RECOMMENDATIONS },
    evidenceRefs: { type: Type.ARRAY, items: { type: Type.STRING } },
    safeSummary: { type: Type.STRING },
    uncertainties: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['recommendation', 'evidenceRefs', 'safeSummary', 'uncertainties'],
};

// --- Safe, non-inventing normalizers for recoverable format differences ---

function unwrapValue(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && 'value' in raw) {
    return raw.value;
  }
  return raw;
}

function normalizeSourceValue(val) {
  const s = String(unwrapValue(val) || '').trim().toLowerCase();
  if (!s) return 'unknown';
  if (EVIDENCE_SOURCES.includes(s)) return s;
  if (s.includes('image') || s.includes('visual') || s.includes('photo') || s.includes('ocr')) {
    return 'observed';
  }
  if (s.includes('user') || s.includes('report') || s.includes('description') || s.includes('claimed')) {
    return 'user_reported';
  }
  if (s.includes('infer') || s.includes('deduc') || s.includes('context')) {
    return 'inferred';
  }
  if (s === 'missing' || s === 'none' || s === 'n/a' || s === 'absent') {
    return 'unknown';
  }
  return val; // Let Zod reject genuinely invalid/unrecoverable tokens
}

function normalizeStringField(raw, fallback = 'unknown') {
  const v = unwrapValue(raw);
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'string') return v.trim() || fallback;
  return raw; // Keep non-string unrecoverable shapes for Zod feedback retry
}

function normalizeStringArray(raw) {
  const v = unwrapValue(raw);
  if (v === null || v === undefined) return [];
  if (Array.isArray(v)) {
    return v
      .map((item) => {
        const u = unwrapValue(item);
        return typeof u === 'string' ? u.trim() : u;
      })
      .filter((x) => x !== '');
  }
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (!trimmed || trimmed.toLowerCase() === 'none' || trimmed.toLowerCase() === 'unknown') {
      return [];
    }
    return [trimmed];
  }
  return raw;
}

export function normalizeVisionPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;

  const rawCat = unwrapValue(raw.category);
  const category =
    typeof rawCat === 'string' && REPORT_CATEGORIES.includes(rawCat.trim().toLowerCase())
      ? rawCat.trim().toLowerCase()
      : rawCat;

  // Separate confidence if accidentally stuffed into a nested object
  let confidence = typeof raw.confidence === 'string' ? raw.confidence.trim().toLowerCase() : undefined;
  if (!confidence && raw.category && typeof raw.category === 'object' && typeof raw.category.confidence === 'string') {
    confidence = raw.category.confidence.trim().toLowerCase();
  }
  if (!CONFIDENCE_LEVELS.includes(confidence)) {
    confidence = 'medium';
  }

  const provenance = {};
  if (raw.provenance && typeof raw.provenance === 'object' && !Array.isArray(raw.provenance)) {
    for (const [k, v] of Object.entries(raw.provenance)) {
      provenance[k] = normalizeSourceValue(v);
    }
  }
  // Extract provenance if Gemini returned { value, source } on top-level fields
  for (const field of PROVENANCE_FIELDS) {
    if (!provenance[field] && raw[field] && typeof raw[field] === 'object' && !Array.isArray(raw[field]) && raw[field].source) {
      provenance[field] = normalizeSourceValue(raw[field].source);
    }
  }

  const safeSummaryRaw = normalizeStringField(raw.safeSummary, '');
  const safeSummary =
    typeof safeSummaryRaw === 'string' ? safeSummaryRaw.slice(0, 400) : safeSummaryRaw;

  return {
    category,
    brand: normalizeStringField(raw.brand, 'unknown'),
    model: normalizeStringField(raw.model, 'unknown'),
    primaryColor: normalizeStringField(raw.primaryColor, 'unknown'),
    secondaryColor: normalizeStringField(raw.secondaryColor, 'unknown'),
    shape: normalizeStringField(raw.shape, 'unknown'),
    distinguishingMarks: normalizeStringArray(raw.distinguishingMarks),
    ocrText: normalizeStringField(raw.ocrText, ''),
    extractedTags: normalizeStringArray(raw.extractedTags),
    unknownFields: normalizeStringArray(raw.unknownFields),
    confidence,
    provenance,
    safeSummary,
  };
}

export function normalizeGenericAgentPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const out = { ...raw };
  for (const arrField of ['evidenceRefs', 'uncertainties', 'supportNotes', 'contradictions', 'absentInformation']) {
    if (arrField in out) {
      out[arrField] = normalizeStringArray(out[arrField]);
    }
  }
  if (typeof out.safeSummary === 'string') {
    out.safeSummary = out.safeSummary.slice(0, 400);
  }
  if (typeof out.questionText === 'string') {
    out.questionText = out.questionText.slice(0, 320);
  }
  return out;
}
