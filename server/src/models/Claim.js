import mongoose from 'mongoose';

const evidenceAssessmentItemSchema = new mongoose.Schema(
  {
    claimField: { type: String, required: true },
    verdict: { type: String, enum: ['SUPPORTED', 'CONTRADICTED', 'UNKNOWN'], required: true },
    reliability: { type: String, enum: ['HIGH', 'MEDIUM', 'LOW'], default: 'MEDIUM' },
    safeNote: { type: String, required: true },
  },
  { _id: false }
);

const claimSchema = new mongoose.Schema(
  {
    foundReportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Report',
      required: true,
    },
    lostReportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Report',
      default: null,
    },
    claimantId: {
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
    // Private evidence — never returned to other claimants or generic queries
    submittedEvidence: {
      distinguishingDetails: { type: String, required: true, maxlength: 1500 },
      serialHint: { type: String, default: '', maxlength: 200 },
      receiptNote: { type: String, default: '', maxlength: 500 },
      answers: [
        {
          featureKey: String,
          answer: String,
        },
      ],
    },
    evidenceAssessment: {
      overallStatus: {
        type: String,
        enum: ['PENDING', 'SUPPORTED', 'CONTRADICTED', 'INSUFFICIENT'],
        default: 'PENDING',
      },
      items: { type: [evidenceAssessmentItemSchema], default: [] },
      arbitrationRecommendation: {
        type: String,
        enum: ['REVIEW', 'HOLD', 'ELIGIBLE_FOR_STAFF_REVIEW'],
        default: 'REVIEW',
      },
      summary: { type: String, default: '' },
      modelOrSource: { type: String, default: 'pending' },
    },
    status: {
      type: String,
      enum: [
        'PENDING',
        'DISPUTED',
        'REVIEW',
        'FINDER_REVIEW',
        'EVIDENCE_REQUESTED',
        'HOLD',
        'APPROVED',
        'REJECTED',
        'RECOVERED',
      ],
      default: 'PENDING',
    },
    finderReviewMessage: { type: String, default: '', maxlength: 500 },
    finderReviewedAt: { type: Date, default: null },
    evidenceRevision: {
      type: Number,
      default: 1,
    },
    isSeed: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

claimSchema.index({ foundReportId: 1, claimantId: 1 }, { unique: true });

export const Claim = mongoose.model('Claim', claimSchema);
