import { z } from 'zod';

export const createClaimSchema = z.object({
  foundReportId: z.string().trim().min(12),
  lostReportId: z.string().trim().min(12).optional().nullable(),
  distinguishingDetails: z.string().trim().min(5).max(1500),
  serialHint: z.string().trim().max(200).optional().default(''),
  receiptNote: z.string().trim().max(500).optional().default(''),
  answers: z
    .array(
      z.object({
        featureKey: z.string().trim().min(1).max(80),
        answer: z.string().trim().min(1).max(500),
      })
    )
    .optional()
    .default([]),
});

export const finderReviewSchema = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT', 'REQUEST_EVIDENCE']),
    message: z.string().trim().max(500).optional().default(''),
    expectedVersion: z.coerce.number().int().min(0),
  })
  .superRefine((value, ctx) => {
    if (value.decision !== 'APPROVE' && value.message.length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['message'],
        message: 'A review message of at least 5 characters is required',
      });
    }
  });

export const redeemPickupSchema = z.object({
  claimantId: z.string().trim().min(12),
  pickupCode: z.string().trim().min(4).max(32),
  expectedVersion: z.coerce.number().int().min(0).optional(),
});
