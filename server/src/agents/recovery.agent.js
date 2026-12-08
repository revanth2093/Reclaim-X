import { Report } from '../models/Report.js';
import { Claim } from '../models/Claim.js';
import { Investigation } from '../models/Investigation.js';
import { generatePickupCode, hashPickupCode, verifyPickupCodeDigest } from '../utils/crypto.js';
import { createSafeNotification } from './tools/notify.js';
import { recordAgentEvent } from './tools/recordEvent.js';
import { HttpError } from '../middleware/error.js';

const PICKUP_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_FAILED_ATTEMPTS = 5;

export async function issuePickupCodeForClaimant({ foundReportId, userId, campusId, reissue = false }) {
  const report = await Report.findOne({ _id: foundReportId, type: 'FOUND', campusId }).select(
    '+custody.pickup.codeDigest'
  );
  if (!report) throw new HttpError(404, 'Found report not found');

  if (report.custody.state === 'RECOVERED') {
    throw new HttpError(409, 'Item has already been recovered');
  }
  if (report.custody.state !== 'AUTHORIZED' || !report.custody.approvedClaimId) {
    throw new HttpError(409, 'Item is not authorized for pickup yet');
  }

  const approvedClaimant = report.custody.claimants.find(
    (c) => c.claimId.toString() === report.custody.approvedClaimId.toString()
  );
  if (!approvedClaimant || approvedClaimant.claimantId.toString() !== userId.toString()) {
    throw new HttpError(403, 'Only the finder-approved claimant may receive a pickup code');
  }

  const existingPickup = report.custody.pickup;
  if (
    !reissue &&
    existingPickup?.codeDigest &&
    !existingPickup.usedAt &&
    existingPickup.expiresAt &&
    new Date(existingPickup.expiresAt).getTime() > Date.now()
  ) {
    throw new HttpError(
      409,
      'An active one-time pickup code was already issued. Request a replacement if the code was lost.'
    );
  }

  const plainCode = generatePickupCode(8);
  const codeDigest = hashPickupCode(plainCode);
  const expiresAt = new Date(Date.now() + PICKUP_TTL_MS);
  const issuedAt = new Date();

  const updated = await Report.findOneAndUpdate(
    {
      _id: report._id,
      'custody.version': report.custody.version,
      'custody.state': 'AUTHORIZED',
      'custody.approvedClaimId': report.custody.approvedClaimId,
    },
    {
      $set: {
        'custody.pickup.codeDigest': codeDigest,
        'custody.pickup.expiresAt': expiresAt,
        'custody.pickup.issuedAt': issuedAt,
        'custody.pickup.usedAt': null,
        'custody.pickup.failedAttempts': 0,
      },
      $inc: { 'custody.version': 1 },
    },
    { new: true }
  );

  if (!updated) {
    throw new HttpError(409, 'Custody state changed concurrently; please retry.');
  }

  return {
    pickupCode: plainCode, // Returned ONLY once to authenticated approved claimant
    expiresAt,
    issuedAt,
    custodyVersion: updated.custody.version,
  };
}

export async function redeemPickupCode({
  foundReportId,
  claimantId,
  plainCode,
  finderUser,
  expectedVersion,
}) {
  const report = await Report.findOne({
    _id: foundReportId,
    type: 'FOUND',
    campusId: finderUser.campusId,
  }).select('+custody.pickup.codeDigest');

  if (!report) throw new HttpError(404, 'Found report not found');
  if (report.userId.toString() !== finderUser._id.toString()) {
    throw new HttpError(403, 'Only the original finder can complete this handover.');
  }

  if (expectedVersion !== undefined && report.custody.version !== expectedVersion) {
    throw new HttpError(409, 'Stale custody version. Refresh case details before redeeming.');
  }
  if (report.custody.state === 'RECOVERED' || report.custody.pickup?.usedAt) {
    throw new HttpError(409, 'Pickup code already redeemed; item is already RECOVERED.');
  }
  if (report.custody.state !== 'AUTHORIZED' || !report.custody.approvedClaimId) {
    throw new HttpError(409, `Cannot redeem pickup when custody state is ${report.custody.state}.`);
  }

  const approvedClaimant = report.custody.claimants.find(
    (c) => c.claimId.toString() === report.custody.approvedClaimId.toString()
  );
  if (!approvedClaimant || approvedClaimant.claimantId.toString() !== claimantId.toString()) {
    throw new HttpError(403, 'Claimant does not match the finder-approved claimant.');
  }

  const pickup = report.custody.pickup || {};
  if (!pickup.codeDigest) {
    throw new HttpError(409, 'No pickup code has been issued yet.');
  }
  if (pickup.expiresAt && new Date(pickup.expiresAt).getTime() <= Date.now()) {
    throw new HttpError(409, 'Pickup code has expired; reissue required.');
  }
  if ((pickup.failedAttempts || 0) >= MAX_FAILED_ATTEMPTS) {
    throw new HttpError(429, 'Pickup code locked after too many failed attempts; issue a replacement code.');
  }

  const valid = verifyPickupCodeDigest(plainCode, pickup.codeDigest);
  if (!valid) {
    await Report.findOneAndUpdate(
      { _id: report._id, 'custody.version': report.custody.version },
      {
        $inc: { 'custody.pickup.failedAttempts': 1, 'custody.version': 1 },
      }
    );
    throw new HttpError(400, 'Invalid pickup code.');
  }

  const now = new Date();
  // Atomic single-use handover with CAS guard
  const redeemed = await Report.findOneAndUpdate(
    {
      _id: report._id,
      'custody.version': report.custody.version,
      'custody.state': 'AUTHORIZED',
      'custody.approvedClaimId': report.custody.approvedClaimId,
      'custody.pickup.usedAt': null,
    },
    {
      $set: {
        state: 'RECOVERED',
        'custody.state': 'RECOVERED',
        'custody.pickup.usedAt': now,
      },
      $inc: { 'custody.version': 1 },
    },
    { new: true }
  );

  if (!redeemed) {
    throw new HttpError(409, 'Concurrent redemption detected; pickup already processed or state changed.');
  }

  // Reconcile approved claim -> RECOVERED; other competing claims -> REJECTED (not awarded)
  await Claim.updateOne(
    { _id: redeemed.custody.approvedClaimId },
    { $set: { status: 'RECOVERED' } }
  );
  await Claim.updateMany(
    { foundReportId: redeemed._id, _id: { $ne: redeemed.custody.approvedClaimId } },
    { $set: { status: 'REJECTED' } }
  );

  // Close ONLY the approved owner's lost investigation & lost report; keep competing owners' missing cases OPEN!
  if (approvedClaimant.lostReportId) {
    await Report.updateOne(
      { _id: approvedClaimant.lostReportId },
      { $set: { state: 'RECOVERED' } }
    );
    const approvedInv = await Investigation.findOneAndUpdate(
      { lostReportId: approvedClaimant.lostReportId },
      {
        $set: {
          status: 'RECOVERED',
          'memory.lastSummary': 'Item recovered via finder-verified single-use pickup code.',
        },
      },
      { new: true }
    );
    if (approvedInv) {
      await recordAgentEvent({
        investigationId: approvedInv._id,
        campusId: redeemed.campusId,
        agent: 'Recovery',
        action: 'RECOVER',
        safeSummary: 'Handover completed via atomic finder-verified pickup code.',
        evidenceRefs: [`found:${redeemed._id}`, `custody_v:${redeemed.custody.version}`],
        outcome: 'SUCCESS',
        modelOrSource: 'deterministic-recovery',
        eventKey: `recover:${redeemed._id}:${redeemed.custody.version}`,
      });
    }
  }

  // Reconcile competing owners' investigations so this recovered found item is removed from their active candidate list
  await Investigation.updateMany(
    {
      campusId: redeemed.campusId,
      lostReportId: { $ne: approvedClaimant.lostReportId },
      'candidateMatches.foundReportId': redeemed._id,
      status: { $ne: 'RECOVERED' },
    },
    {
      $pull: { candidateMatches: { foundReportId: redeemed._id } },
      $set: { status: 'WAITING_MATCH' },
    }
  );

  await createSafeNotification({
    recipientId: approvedClaimant.claimantId,
    campusId: redeemed.campusId,
    type: 'ITEM_RECOVERED',
    safeMessage: `Your item "${redeemed.title}" has been handed over and marked RECOVERED.`,
    reportId: redeemed._id,
    claimId: approvedClaimant.claimId,
    eventKey: `recovered:${redeemed._id}:${approvedClaimant.claimId}`,
  });

  return redeemed;
}
