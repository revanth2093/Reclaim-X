import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    campusId: {
      type: String,
      required: true,
    },
    type: {
      type: String,
      enum: [
        'CANDIDATE_FOUND',
        'QUESTION_ASKED',
        'CLAIM_DISPUTED',
        'CLAIM_UPDATE',
        'STAFF_REVIEW_REQUIRED',
        'RECOVERY_AUTHORIZED',
        'ITEM_RECOVERED',
        'ANALYSIS_FAILED',
      ],
      required: true,
    },
    safeMessage: {
      type: String,
      required: true,
      maxlength: 500,
    },
    investigationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Investigation',
      default: null,
    },
    reportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Report',
      default: null,
    },
    claimId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Claim',
      default: null,
    },
    readAt: {
      type: Date,
      default: null,
    },
    eventKey: {
      type: String,
      required: true,
      unique: true,
    },
  },
  { timestamps: true }
);

notificationSchema.index({ recipientId: 1, createdAt: -1 });

export const Notification = mongoose.model('Notification', notificationSchema);
