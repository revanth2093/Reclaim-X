import { z } from 'zod';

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

export const createReportSchema = z.object({
  type: z.enum(['LOST', 'FOUND']),
  category: z.enum(REPORT_CATEGORIES).default('unknown'),
  title: z.string().trim().min(3).max(140),
  description: z.string().trim().min(8).max(2000),
  occurredAt: z.string().datetime({ offset: true }).or(z.string().min(8)),
  occurredAtUncertaintyHours: z.coerce.number().min(0).max(168).default(4),
  location: z.string().trim().min(2).max(160),
  // Optional public attributes provided by user
  brand: z.string().trim().max(80).optional(),
  model: z.string().trim().max(80).optional(),
  primaryColor: z.string().trim().max(50).optional(),
  // Optional private evidence (never shown to other claimants)
  hiddenMarks: z.string().trim().max(1000).optional(),
  serialOrIdentifierHint: z.string().trim().max(160).optional(),
  receiptOrProofNote: z.string().trim().max(500).optional(),
  finderSecretNotes: z.string().trim().max(1000).optional(),
});

export const answerQuestionSchema = z.object({
  questionId: z.string().trim().min(1),
  answer: z.string().trim().min(1).max(1000),
});
