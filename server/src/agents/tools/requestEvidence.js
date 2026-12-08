import crypto from 'node:crypto';
import { Investigation } from '../../models/Investigation.js';
import { Report } from '../../models/Report.js';
import { createSafeNotification } from './notify.js';

export async function issueEvidenceQuestion({
  investigation,
  targetRole,
  targetReportId,
  featureKey,
  promptText,
  sensitivity = 'medium',
}) {
  if (!investigation || !promptText) return null;

  // Prevent asking the exact same featureKey repeatedly unless previously answered? No, don't duplicate pending or already asked features
  const alreadyAsked = investigation.pendingQuestions.some(
    (q) => q.featureKey === featureKey && q.targetRole === targetRole
  );
  if (alreadyAsked) return null;

  const question = {
    questionId: `q_${crypto.randomBytes(6).toString('hex')}`,
    targetRole,
    targetReportId,
    featureKey,
    promptText: String(promptText).slice(0, 320),
    status: 'PENDING',
    answer: '',
    sensitivity,
    askedAt: new Date(),
    answeredAt: null,
  };

  investigation.pendingQuestions.push(question);
  if (!investigation.memory.askedFeatures.includes(featureKey)) {
    investigation.memory.askedFeatures.push(featureKey);
  }
  investigation.status = 'WAITING_EVIDENCE';

  const targetReport = await Report.findById(targetReportId);
  if (targetReport) {
    const recipientId = targetReport.userId;
    await createSafeNotification({
      recipientId,
      campusId: investigation.campusId,
      type: 'QUESTION_ASKED',
      safeMessage:
        targetRole === 'OWNER'
          ? `RECLAIM X Detective needs one clarifying detail about your lost "${targetReport.title}" to narrow candidates.`
          : `RECLAIM X Detective requests one non-public detail about the found "${targetReport.title}" you logged.`,
      investigationId: investigation._id,
      reportId: targetReport._id,
      eventKey: `question:${investigation._id}:${question.questionId}`,
    });
  }

  return question;
}

export async function escalateCaseForReview({ investigation, reason }) {
  investigation.status = 'REVIEW';
  investigation.memory.lastSummary = reason;
  await Report.updateOne(
    { _id: investigation.lostReportId, state: { $nin: ['RECOVERED', 'CLOSED'] } },
    { $set: { state: 'REVIEW' } }
  );
  return Investigation.findById(investigation._id);
}
