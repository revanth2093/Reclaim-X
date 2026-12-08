import { Report } from '../models/Report.js';
import { Investigation } from '../models/Investigation.js';
import { runVisionAgent } from './vision.agent.js';
import { runMatchingAgent } from './matching.agent.js';
import { runInvestigationAgent } from './investigation.agent.js';
import { runCriticAgent } from './critic.agent.js';
import { recordAgentEvent } from './tools/recordEvent.js';
import { createSafeNotification } from './tools/notify.js';
import { issueEvidenceQuestion, escalateCaseForReview } from './tools/requestEvidence.js';
import { ALLOWED_ORCHESTRATOR_ACTIONS } from './registry.js';

const MAX_STEPS = 5;

export async function analyzeReportAttributes(report) {
  const result = await runVisionAgent(report);

  const updateFields = {
    publicAttributes: result.attributes,
    category: result.category,
    analysisStatus: {
      status: result.ok ? 'COMPLETED' : 'FAILED',
      source: result.source,
      model: result.model,
      error: result.error,
      attempts: result.attempts,
      lastAttemptAt: new Date(),
    },
  };

  if (result.embedding) {
    updateFields.embedding = result.embedding;
  }

  const updated = await Report.findByIdAndUpdate(report._id, { $set: updateFields }, { new: true });
  return { report: updated, visionResult: result };
}

export async function runInvestigationCycle(investigationId) {
  let investigation = await Investigation.findById(investigationId);
  if (!investigation) return null;

  const targetRevision = investigation.evidenceRevision;
  let lostReport = await Report.findById(investigation.lostReportId);
  if (!lostReport || ['RECOVERED', 'CLOSED'].includes(lostReport.state)) {
    return investigation;
  }

  // Bounded loop: observe -> select action -> execute -> persist -> reassess (max 5 steps)
  let step = 0;
  let visionChecked = false;
  let searchDone = false;
  let critiqueDone = false;

  while (step < MAX_STEPS) {
    step += 1;

    // Step 1: Analyze lost report attributes if not yet attempted on current revision
    if (!visionChecked && lostReport.analysisStatus?.status === 'PENDING') {
      visionChecked = true;
      const { report: analyzed, visionResult } = await analyzeReportAttributes(lostReport);
      lostReport = analyzed;

      await recordAgentEvent({
        investigationId: investigation._id,
        campusId: investigation.campusId,
        agent: 'Vision',
        action: 'ANALYZE',
        safeSummary: visionResult.safeSummary,
        evidenceRefs: Object.keys(visionResult.attributes?.provenance || {}),
        outcome: visionResult.ok ? 'SUCCESS' : 'FAILED',
        modelOrSource: visionResult.ok ? visionResult.model : 'user-only-fallback',
        eventKey: `vision:${investigation._id}:rev${targetRevision}:${visionResult.attempts}`,
      });

      if (!visionResult.ok) {
        await createSafeNotification({
          recipientId: lostReport.userId,
          campusId: investigation.campusId,
          type: 'ANALYSIS_FAILED',
          safeMessage: `AI visual extraction could not complete for "${lostReport.title}" (${visionResult.error}). Deterministic matching continues; you can retry AI analysis anytime.`,
          investigationId: investigation._id,
          reportId: lostReport._id,
          eventKey: `analysis-failed:${investigation._id}:rev${targetRevision}`,
        });
      }
      continue;
    }

    // Step 2: Search compatible found reports in campus
    if (!searchDone) {
      searchDone = true;
      const matchResult = await runMatchingAgent(lostReport);
      investigation.candidateMatches = matchResult.candidates;

      await recordAgentEvent({
        investigationId: investigation._id,
        campusId: investigation.campusId,
        agent: 'Matching',
        action: 'SEARCH',
        safeSummary: matchResult.safeSummary,
        evidenceRefs: matchResult.candidates.map((c) => c.alias),
        outcome: 'SUCCESS',
        modelOrSource: matchResult.modelOrSource,
        eventKey: `match:${investigation._id}:rev${targetRevision}`,
      });

      if (matchResult.candidates.length === 0) {
        investigation.status = 'WAITING_MATCH';
        investigation.memory.lastSummary = 'No compatible found items yet; watching incoming campus found reports.';
        await Report.updateOne({ _id: lostReport._id }, { $set: { state: 'WAITING_MATCH' } });
        await investigation.save();
        break;
      }

      // Notify owner about candidate match (idempotent)
      const top = matchResult.candidates[0];
      await createSafeNotification({
        recipientId: lostReport.userId,
        campusId: investigation.campusId,
        type: 'CANDIDATE_FOUND',
        safeMessage: `RECLAIM X identified ${matchResult.candidates.length} candidate match(es) for "${lostReport.title}" (${top.alias}). Review case questions or submit private verification.`,
        investigationId: investigation._id,
        reportId: lostReport._id,
        eventKey: `candidate:${investigation._id}:${top.foundReportId}`,
      });
      continue;
    }

    // Step 3: Critic challenges candidate evidence
    if (!critiqueDone && investigation.candidateMatches.length > 0) {
      critiqueDone = true;
      const critic = await runCriticAgent({ lostReport, investigation });
      investigation.memory.criticFindings = [
        ...(critic.contradictions || []),
        ...(critic.absentInformation || []),
      ].slice(0, 8);

      await recordAgentEvent({
        investigationId: investigation._id,
        campusId: investigation.campusId,
        agent: 'Critic',
        action: 'CRITIQUE',
        safeSummary: critic.safeSummary,
        evidenceRefs: critic.evidenceRefs,
        outcome: critic.contradictions?.length > 0 ? 'HOLD' : 'SUCCESS',
        modelOrSource: critic.modelOrSource,
        eventKey: `critic:${investigation._id}:rev${targetRevision}`,
      });
      continue;
    }

    // Step 4: Investigation agent selects next bounded action (ASK_OWNER / ASK_FINDER / WAIT / REQUEST_REVIEW)
    const candidateIds = investigation.candidateMatches.map((c) => c.foundReportId);
    const candidateDocs = await Report.find({ _id: { $in: candidateIds } });
    const decision = await runInvestigationAgent({ lostReport, investigation, candidateDocs });

    if (!ALLOWED_ORCHESTRATOR_ACTIONS.has(decision.action)) {
      break;
    }

    if (decision.action === 'ASK_OWNER' || decision.action === 'ASK_FINDER') {
      const targetRole = decision.action === 'ASK_FINDER' ? 'FINDER' : 'OWNER';
      const targetReportId =
        targetRole === 'FINDER' && decision.targetReportId
          ? decision.targetReportId
          : lostReport._id;

      const createdQ = await issueEvidenceQuestion({
        investigation,
        targetRole,
        targetReportId,
        featureKey: decision.featureKey,
        promptText: decision.questionText,
      });

      await recordAgentEvent({
        investigationId: investigation._id,
        campusId: investigation.campusId,
        agent: 'Investigation',
        action: decision.action,
        safeSummary: createdQ
          ? decision.safeSummary
          : `Skipped duplicate question for feature "${decision.featureKey}".`,
        evidenceRefs: decision.evidenceRefs,
        outcome: createdQ ? 'SUCCESS' : 'SKIPPED',
        modelOrSource: decision.modelOrSource,
        eventKey: `inv:${investigation._id}:rev${targetRevision}:${decision.action}:${decision.featureKey}`,
      });

      if (createdQ) {
        investigation.status = 'WAITING_EVIDENCE';
        await Report.updateOne({ _id: lostReport._id }, { $set: { state: 'WAITING_EVIDENCE' } });
      } else {
        investigation.status = 'CANDIDATE_FOUND';
        await Report.updateOne({ _id: lostReport._id }, { $set: { state: 'CANDIDATE_FOUND' } });
      }
      await investigation.save();
      break;
    }

    if (decision.action === 'REQUEST_REVIEW' || decision.action === 'ESCALATE') {
      await escalateCaseForReview({ investigation, reason: decision.safeSummary });
      await recordAgentEvent({
        investigationId: investigation._id,
        campusId: investigation.campusId,
        agent: 'Investigation',
        action: decision.action,
        safeSummary: decision.safeSummary,
        evidenceRefs: decision.evidenceRefs,
        outcome: 'ESCALATED',
        modelOrSource: decision.modelOrSource,
        eventKey: `inv:${investigation._id}:rev${targetRevision}:${decision.action}`,
      });
      await investigation.save();
      break;
    }

    // WAIT -> candidate found and ready for claim/verification
    investigation.status =
      investigation.candidateMatches.length > 0 ? 'CANDIDATE_FOUND' : 'WAITING_MATCH';
    investigation.memory.lastSummary = decision.safeSummary;
    await Report.updateOne(
      { _id: lostReport._id, state: { $nin: ['CLAIM_REVIEW', 'DISPUTED', 'REVIEW', 'AUTHORIZED', 'RECOVERED'] } },
      { $set: { state: investigation.status } }
    );
    await recordAgentEvent({
      investigationId: investigation._id,
      campusId: investigation.campusId,
      agent: 'Orchestrator',
      action: 'WAIT',
      safeSummary: decision.safeSummary,
      evidenceRefs: decision.evidenceRefs,
      outcome: 'SUCCESS',
      modelOrSource: decision.modelOrSource,
      eventKey: `orch-wait:${investigation._id}:rev${targetRevision}`,
    });
    await investigation.save();
    break;
  }

  return Investigation.findById(investigation._id);
}
