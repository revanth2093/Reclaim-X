import mongoose from 'mongoose';

const agentEventSchema = new mongoose.Schema(
  {
    investigationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Investigation',
      required: true,
    },
    campusId: {
      type: String,
      required: true,
    },
    agent: {
      type: String,
      enum: [
        'Orchestrator',
        'Vision',
        'Matching',
        'Investigation',
        'Critic',
        'Verification',
        'Arbitration',
        'Notification',
        'Recovery',
      ],
      required: true,
    },
    action: {
      type: String,
      enum: [
        'ANALYZE',
        'SEARCH',
        'ASK_OWNER',
        'ASK_FINDER',
        'CRITIQUE',
        'VERIFY',
        'ARBITRATE',
        'NOTIFY',
        'WAIT',
        'ESCALATE',
        'REQUEST_REVIEW',
        'RECOVER',
      ],
      required: true,
    },
    safeSummary: {
      type: String,
      required: true,
      maxlength: 600,
    },
    evidenceRefs: {
      type: [String],
      default: [],
    },
    outcome: {
      type: String,
      enum: ['SUCCESS', 'FAILED', 'SKIPPED', 'ESCALATED', 'HOLD'],
      required: true,
    },
    modelOrSource: {
      type: String,
      required: true,
      default: 'deterministic-policy',
    },
    eventKey: {
      type: String,
      required: true,
      unique: true,
    },
  },
  { timestamps: true }
);

agentEventSchema.index({ investigationId: 1, createdAt: 1 });

export const AgentEvent = mongoose.model('AgentEvent', agentEventSchema);
