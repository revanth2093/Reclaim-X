import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { redeemLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import { redeemPickupSchema } from '../schemas/claim.schema.js';
import {
  issuePickupCodeForClaimant,
  redeemPickupCode,
} from '../agents/recovery.agent.js';
import { Report } from '../models/Report.js';
import { HttpError } from '../middleware/error.js';

const router = Router();

router.post('/:reportId/issue', authenticate, async (req, res, next) => {
  try {
    const reissueRequested = Boolean(req.body?.reissue);
    let targetUserId = req.user._id;

    // Staff may issue a replacement for the approved claimant; claimants can only reissue for themselves.
    if (reissueRequested && req.body?.claimantId && req.user.role === 'admin') {
      targetUserId = req.body.claimantId;
    }

    const result = await issuePickupCodeForClaimant({
      foundReportId: req.params.reportId,
      userId: targetUserId,
      campusId: req.user.campusId,
      reissue: reissueRequested,
    });

    return res.json({ data: result, error: null });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/:reportId/redeem',
  authenticate,
  redeemLimiter,
  validateBody(redeemPickupSchema),
  async (req, res, next) => {
    try {
      const updated = await redeemPickupCode({
        foundReportId: req.params.reportId,
        claimantId: req.validatedBody.claimantId,
        plainCode: req.validatedBody.pickupCode,
        finderUser: req.user,
        expectedVersion: req.validatedBody.expectedVersion,
      });

      return res.json({
        data: {
          reportId: updated._id.toString(),
          custodyState: updated.custody.state,
          custodyVersion: updated.custody.version,
          usedAt: updated.custody.pickup?.usedAt,
        },
        error: null,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.get('/:reportId/status', authenticate, async (req, res, next) => {
  try {
    const report = await Report.findOne({
      _id: req.params.reportId,
      type: 'FOUND',
      campusId: req.user.campusId,
    }).select('title category custody.state custody.version custody.approvedClaimId custody.claimants custody.pickup.issuedAt custody.pickup.expiresAt custody.pickup.usedAt');

    if (!report) throw new HttpError(404, 'Report not found');

    const isClaimant = report.custody.claimants.some(
      (c) => c.claimantId.toString() === req.user._id.toString()
    );
    if (!isClaimant && req.user.role !== 'admin') {
      throw new HttpError(403, 'Not authorized to inspect recovery status for this item');
    }

    const approvedClaimant = report.custody.claimants.find(
      (c) =>
        report.custody.approvedClaimId &&
        c.claimId.toString() === report.custody.approvedClaimId.toString()
    );

    const isApprovedUser =
      approvedClaimant && approvedClaimant.claimantId.toString() === req.user._id.toString();

    return res.json({
      data: {
        reportId: report._id.toString(),
        title: report.title,
        category: report.category,
        custodyState: report.custody.state,
        custodyVersion: report.custody.version,
        isApprovedClaimant: Boolean(isApprovedUser),
        pickupIssuedAt: isApprovedUser || req.user.role === 'admin' ? report.custody.pickup?.issuedAt : null,
        pickupExpiresAt: isApprovedUser || req.user.role === 'admin' ? report.custody.pickup?.expiresAt : null,
        pickupUsedAt: report.custody.pickup?.usedAt || null,
      },
      error: null,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
