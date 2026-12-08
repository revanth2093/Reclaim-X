import crypto from 'node:crypto';
import { AgentEvent } from '../../models/AgentEvent.js';

export async function recordAgentEvent({
  investigationId,
  campusId,
  agent,
  action,
  safeSummary,
  evidenceRefs = [],
  outcome = 'SUCCESS',
  modelOrSource = 'deterministic-policy',
  eventKey,
}) {
  const key =
    eventKey ||
    `${investigationId}:${agent}:${action}:${Date.now()}:${crypto.randomBytes(4).toString('hex')}`;

  try {
    return await AgentEvent.findOneAndUpdate(
      { eventKey: key },
      {
        $setOnInsert: {
          investigationId,
          campusId,
          agent,
          action,
          safeSummary: String(safeSummary || '').slice(0, 580),
          evidenceRefs: evidenceRefs.slice(0, 12),
          outcome,
          modelOrSource,
          eventKey: key,
        },
      },
      { upsert: true, new: true }
    );
  } catch (err) {
    if (err.code === 11000) {
      return AgentEvent.findOne({ eventKey: key });
    }
    throw err;
  }
}
