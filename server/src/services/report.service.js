import { env } from '../config/env.js';
import { Report } from '../models/Report.js';
import { Investigation } from '../models/Investigation.js';
import { AgentEvent } from '../models/AgentEvent.js';
import { HttpError } from '../middleware/error.js';
import { analyzeReportAttributes } from '../agents/orchestrator.js';
import { recordAgentEvent } from '../agents/tools/recordEvent.js';
import { wakeCompatibleInvestigationsForFoundReport, processPendingJobsOnce } from './job.service.js';

export function sanitizeReportForOwner(report) {
  const obj = report.toObject ? report.toObject() : { ...report };
  delete obj.privateEvidence;
  delete obj.embedding;
  if (obj.custody) {
    delete obj.custody.pickup;
    obj.custody = {
      state: obj.custody.state,
      version: obj.custody.version,
      claimantCount: Array.isArray(obj.custody.claimants) ? obj.custody.claimants.length : 0,
      approvedClaimId: obj.custody.approvedClaimId || null,
    };
  }
  return obj;
}

export async function createReport({ user, data, mediaList = [] }) {
  const occurredAtDate = new Date(data.occurredAt);
  if (Number.isNaN(occurredAtDate.getTime())) {
    throw new HttpError(400, 'Invalid occurredAt date');
  }

  const imageRefs = mediaList.map((m) => ({
    mediaId: m.mediaId,
    filename: m.filename,
    originalName: m.originalName,
    mimeType: m.mimeType,
    size: m.size,
  }));

  const report = await Report.create({
    type: data.type,
    userId: user._id,
    campusId: user.campusId,
    category: data.category,
    title: data.title,
    description: data.description,
    occurredAt: occurredAtDate,
    occurredAtUncertaintyHours: data.occurredAtUncertaintyHours,
    location: data.location,
    imageRefs,
    publicAttributes: {
      brand: data.brand || 'unknown',
      model: data.model || 'unknown',
      primaryColor: data.primaryColor || 'unknown',
      secondaryColor: 'unknown',
      shape: 'unknown',
      distinguishingMarks: [],
      ocrText: '',
      extractedTags: [],
      unknownFields: [],
      provenance: {
        brand: data.brand ? 'user_reported' : 'unknown',
        model: data.model ? 'user_reported' : 'unknown',
        primaryColor: data.primaryColor ? 'user_reported' : 'unknown',
      },
    },
    privateEvidence: {
      hiddenMarks: data.hiddenMarks || '',
      serialOrIdentifierHint: data.serialOrIdentifierHint || '',
      receiptOrProofNote: data.receiptOrProofNote || '',
      finderSecretNotes: data.type === 'FOUND' ? data.finderSecretNotes || '' : '',
      finderAnswers: [],
    },
    state: data.type === 'LOST' ? 'ANALYZING' : 'OPEN',
    analysisStatus: {
      status: 'PENDING',
      source: 'none',
      attempts: 0,
    },
  });

  if (report.type === 'LOST') {
    const investigation = await Investigation.create({
      lostReportId: report._id,
      userId: user._id,
      campusId: user.campusId,
      status: 'OPEN',
      evidenceRevision: 1,
      processedRevision: 0,
      jobStatus: 'QUEUED',
    });

    // Trigger immediate non-blocking worker kick in non-test environments
    if (env.nodeEnv !== 'test' && process.env.NODE_ENV !== 'test') {
      setImmediate(() => {
        processPendingJobsOnce().catch(() => {});
      });
    }

    return {
      report: sanitizeReportForOwner(report),
      investigationId: investigation._id.toString(),
    };
  }

  // FOUND report: analyze immediately or queue via worker, and wake waiting LOST investigations
  if (env.nodeEnv !== 'test' && process.env.NODE_ENV !== 'test') {
    setImmediate(async () => {
      try {
        const { report: analyzed } = await analyzeReportAttributes(report);
        await wakeCompatibleInvestigationsForFoundReport(analyzed);
        await processPendingJobsOnce();
      } catch {
        // Worker will retry pending FOUND report automatically
      }
    });
  }

  return {
    report: sanitizeReportForOwner(report),
    investigationId: null,
  };
}

export async function retryReportAnalysis({ reportId, user }) {
  const report = await Report.findOne({ _id: reportId, campusId: user.campusId });
  if (!report) throw new HttpError(404, 'Report not found');

  if (report.userId.toString() !== user._id.toString() && user.role !== 'admin') {
    throw new HttpError(403, 'Not authorized to retry analysis on this report');
  }

  const { report: analyzed, visionResult } = await analyzeReportAttributes(report);

  if (analyzed.type === 'LOST') {
    const inv = await Investigation.findOneAndUpdate(
      { lostReportId: analyzed._id },
      { $inc: { evidenceRevision: 1 }, $set: { jobStatus: 'QUEUED' } },
      { new: true }
    );
    if (inv) {
      await recordAgentEvent({
        investigationId: inv._id,
        campusId: analyzed.campusId,
        agent: 'Vision',
        action: 'ANALYZE',
        safeSummary: visionResult.safeSummary,
        evidenceRefs: Object.keys(visionResult.attributes?.provenance || {}),
        outcome: visionResult.ok ? 'SUCCESS' : 'FAILED',
        modelOrSource: visionResult.ok ? visionResult.model : 'user-only-fallback',
        eventKey: `vision-retry:${inv._id}:${Date.now()}`,
      });
    }
  } else {
    await wakeCompatibleInvestigationsForFoundReport(analyzed);
  }

  return {
    report: sanitizeReportForOwner(analyzed),
    visionOk: visionResult.ok,
    error: visionResult.error,
  };
}

export async function getAuthorizedReport({ reportId, user }) {
  const report = await Report.findOne({ _id: reportId, campusId: user.campusId });
  if (!report) throw new HttpError(404, 'Report not found');

  const isOwner = report.userId.toString() === user._id.toString();
  if (!isOwner && user.role !== 'admin') {
    throw new HttpError(403, 'Not authorized to view this report');
  }
  return sanitizeReportForOwner(report);
}

export async function submitInvestigationAnswer({ investigationId, user, questionId, answer }) {
  const inv = await Investigation.findOne({ _id: investigationId, campusId: user.campusId });
  if (!inv) throw new HttpError(404, 'Investigation not found');

  const question = inv.pendingQuestions.find((q) => q.questionId === questionId);
  if (!question) throw new HttpError(404, 'Question not found');
  if (question.status === 'ANSWERED') {
    throw new HttpError(409, 'Question has already been answered');
  }

  const targetReport = await Report.findById(question.targetReportId).select('+privateEvidence');
  if (!targetReport) throw new HttpError(404, 'Target report not found');

  const isTargetAuthor = targetReport.userId.toString() === user._id.toString();
  if (!isTargetAuthor && user.role !== 'admin') {
    throw new HttpError(403, 'Not authorized to answer this evidence request');
  }

  question.status = 'ANSWERED';
  question.answer = answer;
  question.answeredAt = new Date();

  if (question.targetRole === 'OWNER') {
    // Enrich lost report publicAttributes for matching based on featureKey
    const attrs = targetReport.publicAttributes || {};
    if (question.featureKey === 'primaryColor') attrs.primaryColor = answer;
    else if (question.featureKey === 'brand') attrs.brand = answer;
    else if (question.featureKey === 'model') attrs.model = answer;
    else if (question.featureKey === 'shape_material') attrs.shape = answer;
    else {
      attrs.distinguishingMarks = [...(attrs.distinguishingMarks || []), answer];
    }
    targetReport.publicAttributes = attrs;
    await targetReport.save();
  } else if (question.targetRole === 'FINDER') {
    // Store finder answer strictly inside privateEvidence — never leaked to claimants!
    targetReport.privateEvidence = targetReport.privateEvidence || {};
    targetReport.privateEvidence.finderAnswers = targetReport.privateEvidence.finderAnswers || [];
    targetReport.privateEvidence.finderAnswers.push({
      featureKey: question.featureKey,
      answer,
      answeredAt: new Date(),
    });
    await targetReport.save();
  }

  inv.evidenceRevision += 1;
  inv.jobStatus = 'QUEUED';
  inv.status = 'ANALYZING';
  await inv.save();

  await recordAgentEvent({
    investigationId: inv._id,
    campusId: inv.campusId,
    agent: 'Orchestrator',
    action: question.targetRole === 'OWNER' ? 'ASK_OWNER' : 'ASK_FINDER',
    safeSummary: `${question.targetRole} submitted clarifying evidence for "${question.featureKey}"; re-evaluating candidates.`,
    evidenceRefs: [`question:${question.questionId}`],
    outcome: 'SUCCESS',
    modelOrSource: 'user-evidence',
    eventKey: `answer:${inv._id}:${question.questionId}`,
  });

  if (env.nodeEnv !== 'test' && process.env.NODE_ENV !== 'test') {
    setImmediate(() => {
      processPendingJobsOnce().catch(() => {});
    });
  }

  return inv;
}

export async function getFinderPendingQuestions(user) {
  const myFound = await Report.find({ userId: user._id, type: 'FOUND', campusId: user.campusId }).select('_id title');
  if (myFound.length === 0) return [];
  const foundIds = myFound.map((r) => r._id);
  const titleMap = new Map(myFound.map((r) => [r._id.toString(), r.title]));

  const invs = await Investigation.find({
    campusId: user.campusId,
    'pendingQuestions.targetReportId': { $in: foundIds },
    'pendingQuestions.targetRole': 'FINDER',
  }).select('_id pendingQuestions');

  const results = [];
  for (const inv of invs) {
    for (const q of inv.pendingQuestions) {
      if (q.targetRole === 'FINDER' && foundIds.some((id) => id.equals(q.targetReportId))) {
        results.push({
          investigationId: inv._id.toString(),
          reportId: q.targetReportId.toString(),
          reportTitle: titleMap.get(q.targetReportId.toString()) || 'Found Item',
          questionId: q.questionId,
          featureKey: q.featureKey,
          promptText: q.promptText,
          status: q.status,
          askedAt: q.askedAt,
          answeredAt: q.answeredAt,
        });
      }
    }
  }
  return results;
}
