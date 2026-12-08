import mongoose from 'mongoose';
import { Report } from '../models/Report.js';
import { Claim } from '../models/Claim.js';
import { Investigation } from '../models/Investigation.js';
import { runVerificationAgent } from '../agents/verification.agent.js';
import { runArbitrationAgent } from '../agents/arbitration.agent.js';
import { createSafeNotification } from '../agents/tools/notify.js';
import { recordAgentEvent } from '../agents/tools/recordEvent.js';
import { HttpError } from '../middleware/error.js';

export async function submitClaim({ user, data }) {
  const foundReport = await Report.findOne({
    _id: data.foundReportId,
    type: 'FOUND',
    campusId: user.campusId,
  }).select('+privateEvidence +custody.pickup.codeDigest');

  if (!foundReport) {
    throw new HttpError(404, 'Found item report not found in your campus');
  }
  if (foundReport.userId.toString() === user._id.toString()) {
    throw new HttpError(400, 'You cannot file an ownership claim on a found report you submitted');
  }
  if (foundReport.custody.state === 'RECOVERED' || foundReport.state === 'RECOVERED') {
    throw new HttpError(409, 'This item has already been recovered and cannot accept new claims');
  }

  let lostReport = null;
  if (data.lostReportId) {
    lostReport = await Report.findOne({
      _id: data.lostReportId,
      type: 'LOST',
      userId: user._id,
      campusId: user.campusId,
    }).select('+privateEvidence');
    if (!lostReport) {
      throw new HttpError(404, 'Referenced lost report not found for your account');
    }
  }

  // Upsert Claim idempotently or get existing claimId before canonical CAS
  let claim = await Claim.findOne({
    foundReportId: foundReport._id,
    claimantId: user._id,
  });
  if (claim && ['APPROVED', 'REJECTED', 'RECOVERED'].includes(claim.status)) {
    throw new HttpError(409, 'This claim has already been decided and cannot be changed');
  }

  const isUpdate = Boolean(claim);
  const nextEvidenceRev = isUpdate ? (claim.evidenceRevision || 1) + 1 : 1;
  const claimId = claim ? claim._id : new mongoose.Types.ObjectId();

  const snapshot = {
    distinguishingDetails: data.distinguishingDetails,
    serialHint: data.serialHint || '',
    receiptNote: data.receiptNote || '',
    answers: data.answers || [],
  };

  // Determine canonical custody transition on the FOUND aggregate FIRST via atomic CAS
  const existingClaimants = foundReport.custody.claimants || [];
  const otherClaimants = existingClaimants.filter(
    (c) =>
      c.claimantId.toString() !== user._id.toString() &&
      c.status !== 'REJECTED'
  ).map((c) => ({
    ...c.toObject(),
    status: c.status === 'APPROVED' ? 'VERIFIED' : c.status,
  }));
  const totalClaimantsAfter = otherClaimants.length + 1;
  const nextCustodyState = totalClaimantsAfter > 1 ? 'DISPUTED' : 'REVIEW';

  const newEntry = {
    claimId,
    claimantId: user._id,
    lostReportId: lostReport ? lostReport._id : null,
    status: 'PENDING',
    evidenceRevision: nextEvidenceRev,
    submittedAt: new Date(),
    submittedEvidenceSnapshot: snapshot,
  };

  const updatedClaimants = [...otherClaimants, newEntry];

  // Claim arrival or evidence change invalidates any prior approval and unused pickup code!
  const updatedFound = await Report.findOneAndUpdate(
    {
      _id: foundReport._id,
      'custody.version': foundReport.custody.version,
      'custody.state': { $ne: 'RECOVERED' },
    },
    {
      $set: {
        state: nextCustodyState,
        'custody.state': nextCustodyState,
        'custody.claimants': updatedClaimants,
        'custody.approvedClaimId': null,
        'custody.pickup.codeDigest': null,
        'custody.pickup.expiresAt': null,
        'custody.pickup.issuedAt': null,
        'custody.pickup.usedAt': null,
        'custody.pickup.failedAttempts': 0,
      },
      $inc: { 'custody.version': 1 },
    },
    { new: true }
  ).select('+privateEvidence');

  if (!updatedFound) {
    throw new HttpError(409, 'Concurrent custody modification occurred; please retry submitting claim.');
  }

  // Reconcile Claim mirror document idempotently
  if (!claim) {
    claim = await Claim.create({
      _id: claimId,
      foundReportId: foundReport._id,
      lostReportId: lostReport ? lostReport._id : null,
      claimantId: user._id,
      campusId: user.campusId,
      submittedEvidence: snapshot,
      status: nextCustodyState === 'DISPUTED' ? 'DISPUTED' : 'FINDER_REVIEW',
      finderReviewMessage: '',
      finderReviewedAt: null,
      evidenceRevision: nextEvidenceRev,
    });
  } else {
    claim.submittedEvidence = snapshot;
    claim.lostReportId = lostReport ? lostReport._id : claim.lostReportId;
    claim.evidenceRevision = nextEvidenceRev;
    claim.status = nextCustodyState === 'DISPUTED' ? 'DISPUTED' : 'FINDER_REVIEW';
    claim.finderReviewMessage = '';
    claim.finderReviewedAt = null;
    await claim.save();
  }

  // Run Verification agent for this claim
  const verification = await runVerificationAgent({
    claim,
    foundReport: updatedFound,
    lostReport,
  });

  claim.evidenceAssessment = {
    overallStatus: verification.overallStatus,
    items: verification.items,
    arbitrationRecommendation: 'REVIEW',
    summary: verification.safeSummary,
    modelOrSource: verification.modelOrSource,
  };
  await claim.save();

  // Re-run Arbitration across ALL active claims on this found item
  const allClaims = await Claim.find({
    foundReportId: updatedFound._id,
    status: { $ne: 'REJECTED' },
  });
  const arbitration = await runArbitrationAgent({
    foundReport: updatedFound,
    claims: allClaims,
  });

  // Update canonical claimant status + Claim mirror statuses
  const claimantVerifiedStatus =
    verification.overallStatus === 'SUPPORTED'
      ? 'VERIFIED'
      : verification.overallStatus === 'CONTRADICTED'
      ? 'CONTRADICTED'
      : 'HOLD';

  await Report.updateOne(
    { _id: updatedFound._id, 'custody.claimants.claimId': claim._id },
    { $set: { 'custody.claimants.$.status': claimantVerifiedStatus } }
  );

  await Claim.updateMany(
    {
      foundReportId: updatedFound._id,
      status: {
        $in: ['PENDING', 'DISPUTED', 'REVIEW', 'FINDER_REVIEW', 'HOLD', 'APPROVED'],
      },
    },
    {
      $set: {
        'evidenceAssessment.arbitrationRecommendation': arbitration.recommendation,
        status: totalClaimantsAfter > 1 ? 'DISPUTED' : 'FINDER_REVIEW',
      },
    }
  );

  // If disputed (2+ claimants), update ALL competing claims to DISPUTED and notify all claimants safely
  if (totalClaimantsAfter > 1) {
    for (const c of allClaims) {
      await createSafeNotification({
        recipientId: c.claimantId,
        campusId: user.campusId,
        type: 'CLAIM_DISPUTED',
        safeMessage: `Multiple ownership claims exist for "${updatedFound.title}". The finder is reviewing the evidence before custody can be released.`,
        reportId: updatedFound._id,
        claimId: c._id,
        eventKey: `dispute:${updatedFound._id}:v${updatedFound.custody.version}:${c.claimantId}`,
      });
    }
  }

  await createSafeNotification({
    recipientId: user._id,
    campusId: user.campusId,
    type: 'CLAIM_UPDATE',
    safeMessage: `Your ownership claim for "${updatedFound.title}" was submitted to the finder for review.`,
    reportId: updatedFound._id,
    claimId: claim._id,
    eventKey: `claim-logged:${claim._id}:rev${nextEvidenceRev}`,
  });
  await createSafeNotification({
    recipientId: updatedFound.userId,
    campusId: user.campusId,
    type: 'CLAIM_UPDATE',
    safeMessage: `A potential owner submitted a claim for "${updatedFound.title}". Review it in Incoming Claims.`,
    reportId: updatedFound._id,
    claimId: claim._id,
    eventKey: `claim-submitted:${claim._id}:rev${nextEvidenceRev}`,
  });

  // Update claimant's own Investigation (if linked) and log AgentEvents without leaking competing info!
  if (lostReport) {
    const invStatus = totalClaimantsAfter > 1 ? 'DISPUTED' : 'CLAIM_REVIEW';
    await Report.updateOne({ _id: lostReport._id }, { $set: { state: invStatus } });
    const inv = await Investigation.findOneAndUpdate(
      { lostReportId: lostReport._id },
      { $set: { status: invStatus } },
      { new: true }
    );
    if (inv) {
      await recordAgentEvent({
        investigationId: inv._id,
        campusId: user.campusId,
        agent: 'Verification',
        action: 'VERIFY',
        safeSummary: verification.safeSummary,
        evidenceRefs: verification.evidenceRefs,
        outcome: verification.overallStatus === 'CONTRADICTED' ? 'HOLD' : 'SUCCESS',
        modelOrSource: verification.modelOrSource,
        eventKey: `verify:${inv._id}:${claim._id}:rev${nextEvidenceRev}`,
      });

      await recordAgentEvent({
        investigationId: inv._id,
        campusId: user.campusId,
        agent: 'Arbitration',
        action: 'ARBITRATE',
        safeSummary: arbitration.safeSummary,
        evidenceRefs: arbitration.evidenceRefs,
        outcome: ['HOLD', 'REVIEW'].includes(arbitration.recommendation) ? 'HOLD' : 'ESCALATED',
        modelOrSource: arbitration.modelOrSource,
        eventKey: `arbitrate:${inv._id}:${updatedFound._id}:v${updatedFound.custody.version}`,
      });
    }
  }

  return {
    claim: await Claim.findById(claim._id),
    custodyState: updatedFound.custody.state,
    custodyVersion: updatedFound.custody.version,
    arbitrationRecommendation: arbitration.recommendation,
  };
}

function canFinderApprove(claim, otherClaims) {
  return (
    claim.status !== 'EVIDENCE_REQUESTED' &&
    claim.evidenceAssessment?.overallStatus === 'SUPPORTED' &&
    claim.evidenceAssessment?.arbitrationRecommendation === 'ELIGIBLE_FOR_STAFF_REVIEW' &&
    otherClaims.every(
      (other) =>
        other.status === 'REJECTED' ||
        (other.status !== 'EVIDENCE_REQUESTED' &&
          other.evidenceAssessment?.overallStatus === 'CONTRADICTED')
    )
  );
}

export async function getIncomingClaimsForFinder(user) {
  const foundReports = await Report.find({
    type: 'FOUND',
    userId: user._id,
    campusId: user.campusId,
    'custody.claimants.0': { $exists: true },
  })
    .select('title category location custody.state custody.version custody.approvedClaimId custody.claimants')
    .sort({ updatedAt: -1 });

  const reportIds = foundReports.map((report) => report._id);
  const claims = await Claim.find({
    foundReportId: { $in: reportIds },
    campusId: user.campusId,
  })
    .populate('claimantId', 'name')
    .populate('lostReportId', 'title category')
    .sort({ createdAt: 1 });

  const claimsByReport = new Map();
  for (const claim of claims) {
    const key = claim.foundReportId.toString();
    const list = claimsByReport.get(key) || [];
    list.push(claim);
    claimsByReport.set(key, list);
  }

  return foundReports.flatMap((report) => {
    const canonical = report.custody.claimants || [];
    const reportClaims = (claimsByReport.get(report._id.toString()) || []).map((claim) => {
      const canonicalEntry = canonical.find(
        (entry) => entry.claimId.toString() === claim._id.toString()
      );
      return {
        id: claim._id.toString(),
        status: claim.status,
        canonicalStatus: canonicalEntry?.status || claim.status,
        claimant: {
          id: claim.claimantId?._id?.toString() || claim.claimantId?.toString(),
          name: claim.claimantId?.name || 'Claimant',
        },
        lostItem: claim.lostReportId
          ? { title: claim.lostReportId.title, category: claim.lostReportId.category }
          : null,
        submittedEvidence: claim.submittedEvidence,
        evidenceAssessment: {
          overallStatus: claim.evidenceAssessment?.overallStatus,
          arbitrationRecommendation: claim.evidenceAssessment?.arbitrationRecommendation,
          summary: claim.evidenceAssessment?.summary,
          modelOrSource: claim.evidenceAssessment?.modelOrSource,
          items: claim.evidenceAssessment?.items || [],
        },
        finderReviewMessage: claim.finderReviewMessage || '',
        submittedAt: claim.createdAt,
        canApprove: canFinderApprove(
          claim,
          (claimsByReport.get(report._id.toString()) || []).filter(
            (other) => other._id.toString() !== claim._id.toString()
          )
        ),
      };
    });

    if (reportClaims.length === 0) return [];
    const activeCount = reportClaims.filter(
      (claim) => !['REJECTED', 'RECOVERED'].includes(claim.status)
    ).length;
    if (activeCount === 0 && report.custody.state !== 'AUTHORIZED') return [];

    return [{
      foundReport: {
        id: report._id.toString(),
        title: report.title,
        category: report.category,
        location: report.location,
        custodyState: report.custody.state,
        custodyVersion: report.custody.version,
        approvedClaimId: report.custody.approvedClaimId?.toString() || null,
      },
      claims: reportClaims,
    }];
  });
}

export async function reviewClaimAsFinder({ claimId, user, decision, message = '', expectedVersion }) {
  const claim = await Claim.findOne({ _id: claimId, campusId: user.campusId });
  if (!claim) throw new HttpError(404, 'Claim not found');

  const report = await Report.findOne({
    _id: claim.foundReportId,
    type: 'FOUND',
    userId: user._id,
    campusId: user.campusId,
  }).select('+custody.pickup.codeDigest');
  if (!report) {
    throw new HttpError(403, 'Only the original finder can review claims for this item');
  }
  if (report.custody.version !== expectedVersion) {
    throw new HttpError(409, 'Custody changed; refresh Incoming Claims before deciding.');
  }
  if (['RECOVERED', 'AUTHORIZED'].includes(report.custody.state)) {
    throw new HttpError(409, 'This item is not open for claim review');
  }
  if (['REJECTED', 'APPROVED', 'RECOVERED'].includes(claim.status)) {
    throw new HttpError(409, 'This claim has already been decided');
  }

  const canonicalClaimants = report.custody.claimants || [];
  const targetEntry = canonicalClaimants.find(
    (entry) =>
      entry.claimId.toString() === claim._id.toString() &&
      entry.claimantId.toString() === claim.claimantId.toString()
  );
  if (!targetEntry || targetEntry.status === 'REJECTED') {
    throw new HttpError(409, 'Claim is no longer active for this item');
  }

  const activeClaims = await Claim.find({
    foundReportId: report._id,
    campusId: user.campusId,
    status: { $nin: ['REJECTED', 'RECOVERED'] },
  });
  const selectedClaim = activeClaims.find((item) => item._id.equals(claim._id));
  if (!selectedClaim) throw new HttpError(409, 'Claim is no longer active for review');

  const now = new Date();
  let nextState;
  let nextClaimants;
  let arbitration = null;

  if (decision === 'APPROVE') {
    if (claim.status === 'EVIDENCE_REQUESTED') {
      throw new HttpError(409, 'The claimant must submit the requested evidence before approval');
    }

    arbitration = await runArbitrationAgent({ foundReport: report, claims: activeClaims });
    const otherClaims = activeClaims.filter((item) => !item._id.equals(claim._id));
    if (
      selectedClaim.evidenceAssessment?.overallStatus !== 'SUPPORTED' ||
      arbitration.recommendation !== 'ELIGIBLE_FOR_STAFF_REVIEW' ||
      !otherClaims.every(
        (other) =>
          other.status !== 'EVIDENCE_REQUESTED' &&
          other.evidenceAssessment?.overallStatus === 'CONTRADICTED'
      )
    ) {
      throw new HttpError(
        409,
        'Ownership is still uncertain or disputed. Request more evidence or reject the claim; recovery remains blocked.'
      );
    }

    nextState = 'AUTHORIZED';
    nextClaimants = canonicalClaimants.map((entry) => ({
      ...entry.toObject(),
      status: entry.claimId.toString() === claim._id.toString() ? 'APPROVED' : 'REJECTED',
    }));
  } else if (decision === 'REJECT') {
    nextClaimants = canonicalClaimants.map((entry) =>
      entry.claimId.toString() === claim._id.toString()
        ? { ...entry.toObject(), status: 'REJECTED' }
        : entry.toObject()
    );
    const remaining = nextClaimants.filter(
      (entry) => !['REJECTED'].includes(entry.status)
    ).length;
    nextState = remaining > 1 ? 'DISPUTED' : remaining === 1 ? 'REVIEW' : 'AVAILABLE';
  } else {
    const activeCount = canonicalClaimants.filter(
      (entry) => entry.status !== 'REJECTED'
    ).length;
    nextState = activeCount > 1 ? 'DISPUTED' : 'REVIEW';
    nextClaimants = canonicalClaimants.map((entry) => entry.toObject());
  }

  const update = {
    $set: {
      state: nextState === 'AVAILABLE' ? 'OPEN' : nextState,
      'custody.state': nextState,
      'custody.claimants': nextClaimants,
      'custody.review': {
        adminId: null,
        reviewerId: user._id,
        reason: message,
        decision: decision === 'APPROVE' ? 'FINDER_APPROVE' : decision,
        reviewedAt: now,
        evidenceRevision: targetEntry.evidenceRevision,
      },
    },
    $inc: { 'custody.version': 1 },
  };
  if (decision === 'APPROVE' || decision === 'REJECT') {
    update.$set['custody.approvedClaimId'] =
      decision === 'APPROVE' ? claim._id : null;
    update.$set['custody.pickup.codeDigest'] = null;
    update.$set['custody.pickup.expiresAt'] = null;
    update.$set['custody.pickup.issuedAt'] = null;
    update.$set['custody.pickup.usedAt'] = null;
    update.$set['custody.pickup.failedAttempts'] = 0;
  }

  const updated = await Report.findOneAndUpdate(
    {
      _id: report._id,
      type: 'FOUND',
      userId: user._id,
      campusId: user.campusId,
      'custody.version': expectedVersion,
      'custody.approvedClaimId': null,
      'custody.state': { $in: ['REVIEW', 'DISPUTED', 'AVAILABLE'] },
    },
    update,
    { new: true }
  );
  if (!updated) throw new HttpError(409, 'Concurrent custody change; refresh and retry.');

  if (decision === 'APPROVE') {
    await Claim.updateOne(
      { _id: claim._id },
      { $set: { status: 'APPROVED', finderReviewMessage: message, finderReviewedAt: now } }
    );
    await Claim.updateMany(
      { foundReportId: report._id, _id: { $ne: claim._id } },
      { $set: { status: 'REJECTED', finderReviewedAt: now } }
    );
    if (claim.lostReportId) {
      await Report.updateOne({ _id: claim.lostReportId }, { $set: { state: 'AUTHORIZED' } });
      await Investigation.updateOne(
        { lostReportId: claim.lostReportId },
        { $set: { status: 'AUTHORIZED' } }
      );
    }
    for (const other of activeClaims) {
      if (other._id.equals(claim._id) || !other.lostReportId) continue;
      await Report.updateOne(
        { _id: other.lostReportId, userId: other.claimantId },
        { $set: { state: 'WAITING_MATCH' } }
      );
      await Investigation.updateOne(
        { lostReportId: other.lostReportId, userId: other.claimantId },
        {
          $set: { status: 'WAITING_MATCH' },
          $pull: { candidateMatches: { foundReportId: report._id } },
        }
      );
    }
    for (const other of activeClaims) {
      await createSafeNotification({
        recipientId: other.claimantId,
        campusId: user.campusId,
        type: other._id.equals(claim._id) ? 'RECOVERY_AUTHORIZED' : 'CLAIM_UPDATE',
        safeMessage: other._id.equals(claim._id)
          ? `The finder approved your claim for "${report.title}". Generate your one-time pickup code in Recovery.`
          : `The finder did not approve your claim for "${report.title}".`,
        reportId: report._id,
        claimId: other._id,
        eventKey: `finder-decision:${report._id}:v${updated.custody.version}:${other._id}`,
      });
    }
  } else {
    const claimStatus = decision === 'REJECT' ? 'REJECTED' : 'EVIDENCE_REQUESTED';
    await Claim.updateOne(
      { _id: claim._id },
      {
        $set: {
          status: claimStatus,
          finderReviewMessage: message,
          finderReviewedAt: now,
        },
      }
    );
    await createSafeNotification({
      recipientId: claim.claimantId,
      campusId: user.campusId,
      type: 'CLAIM_UPDATE',
      safeMessage:
        decision === 'REJECT'
          ? `The finder rejected your claim for "${report.title}". ${message}`.trim()
          : `The finder requested more evidence for "${report.title}": ${message}`,
      reportId: report._id,
      claimId: claim._id,
      eventKey: `finder-decision:${report._id}:v${updated.custody.version}:${claim._id}`,
    });
    if (decision === 'REJECT' && claim.lostReportId) {
      await Report.updateOne(
        { _id: claim.lostReportId, userId: claim.claimantId },
        { $set: { state: 'WAITING_MATCH' } }
      );
      await Investigation.updateOne(
        { lostReportId: claim.lostReportId, userId: claim.claimantId },
        {
          $set: { status: 'WAITING_MATCH' },
          $pull: { candidateMatches: { foundReportId: report._id } },
        }
      );
    }
    if (decision === 'REJECT') {
      const remainingClaims = activeClaims.filter((item) => !item._id.equals(claim._id));
      if (remainingClaims.length > 0) {
        const remainingArbitration = await runArbitrationAgent({
          foundReport: updated,
          claims: remainingClaims,
        });
        const remainingStatus = remainingClaims.length > 1 ? 'DISPUTED' : 'CLAIM_REVIEW';
        await Claim.updateMany(
          {
            _id: { $in: remainingClaims.map((item) => item._id) },
            status: { $ne: 'EVIDENCE_REQUESTED' },
          },
          {
            $set: {
              'evidenceAssessment.arbitrationRecommendation':
                remainingArbitration.recommendation,
              status: remainingClaims.length > 1 ? 'DISPUTED' : 'FINDER_REVIEW',
            },
          }
        );
        for (const remaining of remainingClaims) {
          if (!remaining.lostReportId) continue;
          await Report.updateOne(
            { _id: remaining.lostReportId, userId: remaining.claimantId },
            { $set: { state: remainingStatus } }
          );
          await Investigation.updateOne(
            { lostReportId: remaining.lostReportId, userId: remaining.claimantId },
            { $set: { status: remainingStatus } }
          );
        }
      }
    }
  }

  if (claim.lostReportId && decision === 'APPROVE') {
    const investigation = await Investigation.findOne({ lostReportId: claim.lostReportId });
    if (investigation) {
      await recordAgentEvent({
        investigationId: investigation._id,
        campusId: user.campusId,
        agent: 'Arbitration',
        action: 'ARBITRATE',
        safeSummary: `The original finder approved a claim after the evidence review (${arbitration.modelOrSource}).`,
        evidenceRefs: [`claim:${claim._id}`, `custody_v:${updated.custody.version}`],
        outcome: 'SUCCESS',
        modelOrSource: 'finder-review',
        eventKey: `finder-approve:${report._id}:v${updated.custody.version}`,
      });
    }
  }

  return {
    reportId: updated._id.toString(),
    custodyState: updated.custody.state,
    custodyVersion: updated.custody.version,
    claimStatus: decision === 'APPROVE' ? 'APPROVED' : decision === 'REJECT' ? 'REJECTED' : 'EVIDENCE_REQUESTED',
    arbitrationRecommendation: arbitration?.recommendation || null,
  };
}

export async function getAdminDisputes(adminUser) {
  const reports = await Report.find({
    type: 'FOUND',
    campusId: adminUser.campusId,
    'custody.claimants.0': { $exists: true },
  })
    .select('+privateEvidence')
    .populate('userId', 'name email')
    .sort({ updatedAt: -1 });

  const results = [];
  for (const rep of reports) {
    const claims = await Claim.find({ foundReportId: rep._id })
      .populate('claimantId', 'name email')
      .populate('lostReportId', 'title description location occurredAt publicAttributes');

    const arbitration = await runArbitrationAgent({ foundReport: rep, claims });

    results.push({
      foundReport: {
        id: rep._id.toString(),
        title: rep.title,
        description: rep.description,
        category: rep.category,
        location: rep.location,
        occurredAt: rep.occurredAt,
        imageRefs: rep.imageRefs,
        publicAttributes: rep.publicAttributes,
        privateEvidence: rep.privateEvidence,
        finder: rep.userId,
        custody: {
          state: rep.custody.state,
          version: rep.custody.version,
          approvedClaimId: rep.custody.approvedClaimId,
          review: rep.custody.review,
          pickupIssuedAt: rep.custody.pickup?.issuedAt || null,
          pickupUsedAt: rep.custody.pickup?.usedAt || null,
          pickupExpiresAt: rep.custody.pickup?.expiresAt || null,
          claimants: rep.custody.claimants,
        },
      },
      claims: claims.map((c) => {
        const canonical = rep.custody.claimants.find(
          (cc) => cc.claimId.toString() === c._id.toString()
        );
        return {
          id: c._id.toString(),
          claimant: c.claimantId,
          lostReport: c.lostReportId,
          status: c.status,
          canonicalStatus: canonical?.status || c.status,
          evidenceRevision: canonical?.evidenceRevision || c.evidenceRevision,
          submittedEvidence: canonical?.submittedEvidenceSnapshot || c.submittedEvidence,
          evidenceAssessment: c.evidenceAssessment,
          createdAt: c.createdAt,
        };
      }),
      arbitration,
    });
  }
  return results;
}
