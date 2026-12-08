import mongoose from 'mongoose';

const imageRefSchema = new mongoose.Schema(
  {
    mediaId: { type: String, required: true },
    filename: { type: String, required: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
  },
  { _id: false }
);

const custodyClaimantSchema = new mongoose.Schema(
  {
    claimId: { type: mongoose.Schema.Types.ObjectId, required: true },
    claimantId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    lostReportId: { type: mongoose.Schema.Types.ObjectId, ref: 'Report', default: null },
    status: {
      type: String,
      enum: ['PENDING', 'VERIFIED', 'CONTRADICTED', 'HOLD', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
    },
    evidenceRevision: { type: Number, default: 1 },
    submittedAt: { type: Date, default: Date.now },
    submittedEvidenceSnapshot: {
      distinguishingDetails: { type: String, default: '' },
      serialHint: { type: String, default: '' },
      receiptNote: { type: String, default: '' },
      answers: [
        {
          featureKey: String,
          answer: String,
        },
      ],
    },
  },
  { _id: false }
);

const reportSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['LOST', 'FOUND'],
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    campusId: {
      type: String,
      required: true,
      default: 'niat-main',
    },
    category: {
      type: String,
      enum: [
        'electronics',
        'accessories',
        'bags',
        'documents',
        'keys',
        'wearables',
        'books',
        'other',
        'unknown',
      ],
      default: 'unknown',
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    occurredAt: {
      type: Date,
      required: true,
    },
    occurredAtUncertaintyHours: {
      type: Number,
      default: 4,
      min: 0,
      max: 168,
    },
    location: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    imageRefs: {
      type: [imageRefSchema],
      default: [],
    },
    publicAttributes: {
      brand: { type: String, default: 'unknown' },
      model: { type: String, default: 'unknown' },
      primaryColor: { type: String, default: 'unknown' },
      secondaryColor: { type: String, default: 'unknown' },
      shape: { type: String, default: 'unknown' },
      distinguishingMarks: { type: [String], default: [] },
      ocrText: { type: String, default: '' },
      extractedTags: { type: [String], default: [] },
      unknownFields: { type: [String], default: [] },
      confidence: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
      provenance: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    // Never exposed via generic serialization; select: false
    privateEvidence: {
      type: new mongoose.Schema(
        {
          hiddenMarks: { type: String, default: '' },
          serialOrIdentifierHint: { type: String, default: '' },
          receiptOrProofNote: { type: String, default: '' },
          finderSecretNotes: { type: String, default: '' },
          finderAnswers: [
            {
              featureKey: String,
              answer: String,
              answeredAt: Date,
            },
          ],
        },
        { _id: false }
      ),
      select: false,
      default: () => ({}),
    },
    embedding: {
      model: { type: String, default: null },
      dimensions: { type: Number, default: 0 },
      vector: { type: [Number], default: [] },
    },
    state: {
      type: String,
      enum: [
        'OPEN',
        'ANALYZING',
        'WAITING_MATCH',
        'WAITING_EVIDENCE',
        'CANDIDATE_FOUND',
        'CLAIM_REVIEW',
        'DISPUTED',
        'REVIEW',
        'AUTHORIZED',
        'RECOVERED',
        'CLOSED',
      ],
      default: 'OPEN',
    },
    analysisStatus: {
      status: {
        type: String,
        enum: ['PENDING', 'COMPLETED', 'FAILED'],
        default: 'PENDING',
      },
      source: {
        type: String,
        enum: ['gemini', 'user-only', 'none'],
        default: 'none',
      },
      model: { type: String, default: null },
      error: { type: String, default: null },
      attempts: { type: Number, default: 0 },
      lastAttemptAt: { type: Date, default: null },
    },
    // Authoritative custody aggregate on FOUND reports
    custody: {
      state: {
        type: String,
        enum: ['AVAILABLE', 'CLAIMED', 'DISPUTED', 'REVIEW', 'AUTHORIZED', 'RECOVERED'],
        default: 'AVAILABLE',
      },
      claimants: {
        type: [custodyClaimantSchema],
        default: [],
      },
      version: {
        type: Number,
        default: 0,
      },
      approvedClaimId: {
        type: mongoose.Schema.Types.ObjectId,
        default: null,
      },
      pickup: {
        codeDigest: { type: String, default: null, select: false },
        expiresAt: { type: Date, default: null },
        issuedAt: { type: Date, default: null },
        usedAt: { type: Date, default: null },
        failedAttempts: { type: Number, default: 0 },
      },
      review: {
        adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        reviewerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        reason: { type: String, default: '' },
        decision: { type: String, default: '' },
        reviewedAt: { type: Date, default: null },
        evidenceRevision: { type: Number, default: 0 },
      },
    },
    isSeed: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

reportSchema.index({ campusId: 1, type: 1, state: 1, category: 1 });
reportSchema.index({ 'imageRefs.mediaId': 1 });

export const Report = mongoose.model('Report', reportSchema);
