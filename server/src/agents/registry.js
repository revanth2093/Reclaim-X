export const AGENT_REGISTRY = {
  Orchestrator: { name: 'Orchestrator', role: 'Bounded Investigation Coordinator', usesLlm: false },
  Vision: { name: 'Vision', role: 'Multimodal Attribute Extractor', usesLlm: true },
  Matching: { name: 'Matching', role: 'Candidate Retrieval & Signal Scorer', usesLlm: false },
  Investigation: { name: 'Investigation', role: 'Adaptive Entropy Questioner', usesLlm: true },
  Critic: { name: 'Critic', role: 'Contradiction & Uncertainty Auditor', usesLlm: true },
  Verification: { name: 'Verification', role: 'Private Evidence Comparator', usesLlm: true },
  Arbitration: { name: 'Arbitration', role: 'Competing Claim Policy Reviewer', usesLlm: true },
  Notification: { name: 'Notification', role: 'Idempotent Safe Alert Service', usesLlm: false },
  Recovery: { name: 'Recovery', role: 'Atomic Single-Use Custody Handover', usesLlm: false },
};

export const ALLOWED_ORCHESTRATOR_ACTIONS = new Set([
  'ANALYZE',
  'SEARCH',
  'ASK_OWNER',
  'ASK_FINDER',
  'CRITIQUE',
  'NOTIFY',
  'WAIT',
  'ESCALATE',
  'REQUEST_REVIEW',
]);
