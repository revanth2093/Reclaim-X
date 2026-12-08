import mongoose from 'mongoose';

const candidateMatchSchema = new mongoose.Schema(
  {
    foundReportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Report',
      required: true,
    },
    alias: { type: String, required: true }, // e.g. "Candidate A" — safe public alias
    score: { type: Number, required: true },
    coverage: { type: Number, required: true },
    signals: {
      semantic: { type: Number, default: null },
      attributes: { type: Number, default: null },
      location: { type: Number, default: null },
      time: { type: Number, default: null },
      semanticSource: { type: String, default: 'lexical-baseline' },
    },
    evidenceRefs: { type: [String], default: [] },
    contradictions: { type: [String], default: [] },
    uncertainties: { type: [String], default: [] },
    safeOverview: { type: String, default: '' }, // sanitized non-secret summary
    category: { type: String, default: 'unknown' },
  },
  { _id: false }
);

const pendingQuestionSchema = new mongoose.Schema(
  {
    questionId: { type: String, required: true },
    targetRole: { type: String, enum: ['OWNER', 'FINDER'], required: true },
    targetReportId: { type: mongoose.Schema.Types.ObjectId, ref: 'Report', required: true },
    featureKey: { type: String, required: true },
    promptText: { type: String, required: true },
    status: { type: String, enum: ['PENDING', 'ANSWERED'], default: 'PENDING' },
    answer: { type: String, default: '' },
    sensitivity: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    askedAt: { type: Date, default: Date.now },
    answeredAt: { type: Date, default: null },
  },
  { _id: false }
);

const investigationSchema = new mongoose.Schema(
  {
    lostReportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Report',
      required: true,
      unique: true,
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
      index: true,
    },
    status: {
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
      ],
      default: 'OPEN',
    },
    candidateMatches: {
      type: [candidateMatchSchema],
      default: [],
    },
    pendingQuestions: {
      type: [pendingQuestionSchema],
      default: [],
    },
    evidenceRevision: {
      type: Number,
      default: 1,
    },
    processedRevision: {
      type: Number,
      default: 0,
    },
    jobStatus: {
      type: String,
      enum: ['IDLE', 'QUEUED', 'PROCESSING', 'FAILED'],
      default: 'QUEUED',
    },
    leaseUntil: {
      type: Date,
      default: null,
    },
    runToken: {
      type: String,
      default: null,
    },
    retryCount: {
      type: Number,
      default: 0,
    },
    lastError: {
      type: String,
      default: null,
    },
    memory: {
      hypotheses: { type: [String], default: [] },
      eliminatedCandidates: [
        {
          foundReportId: mongoose.Schema.Types.ObjectId,
          reason: String,
        },
      ],
      askedFeatures: { type: [String], default: [] },
      criticFindings: { type: [String], default: [] },
      lastSummary: { type: String, default: '' },
    },
    isSeed: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

investigationSchema.index({ jobStatus: 1, leaseUntil: 1 });

export const Investigation = mongoose.model('Investigation', investigationSchema);
