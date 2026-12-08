import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { apiWriteLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import { createClaimSchema, finderReviewSchema } from '../schemas/claim.schema.js';
import { Claim } from '../models/Claim.js';
import { Report } from '../models/Report.js';
import {
  getIncomingClaimsForFinder,
  reviewClaimAsFinder,
  submitClaim,
} from '../services/claim.service.js';

const router = Router();

router.get('/incoming', authenticate, async (req, res, next) => {
  try {
    const foundReports = await getIncomingClaimsForFinder(req.user);
    return res.json({ data: { foundReports }, error: null });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/:claimId/review',
  authenticate,
  apiWriteLimiter,
  validateBody(finderReviewSchema),
  async (req, res, next) => {
    try {
      const result = await reviewClaimAsFinder({
        claimId: req.params.claimId,
        user: req.user,
        ...req.validatedBody,
      });
      return res.json({ data: result, error: null });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  '/',
  authenticate,
  apiWriteLimiter,
  validateBody(createClaimSchema),
  async (req, res, next) => {
    try {
      const result = await submitClaim({
        user: req.user,
        data: req.validatedBody,
      });
      return res.status(201).json({ data: result, error: null });
    } catch (err) {
      return next(err);
    }
  }
);

router.get('/mine', authenticate, async (req, res, next) => {
  try {
    const claims = await Claim.find({
      claimantId: req.user._id,
      campusId: req.user.campusId,
    })
      .populate('lostReportId', 'title category state')
      .sort({ updatedAt: -1 });

    // Attach ONLY safe found-item status (never found private evidence, photos, or other claimants!)
    const foundIds = claims.map((c) => c.foundReportId);
    const foundReports = await Report.find({ _id: { $in: foundIds } }).select(
      'category location custody.state custody.approvedClaimId'
    );
    const foundMap = new Map(foundReports.map((f) => [f._id.toString(), f]));

    const safeClaims = claims.map((c) => {
      const found = foundMap.get(c.foundReportId.toString());
      const isApprovedOwner =
        found?.custody?.approvedClaimId &&
        found.custody.approvedClaimId.toString() === c._id.toString();

      return {
        id: c._id.toString(),
        foundReportId: c.foundReportId.toString(),
        lostReport: c.lostReportId,
        status: c.status,
        evidenceRevision: c.evidenceRevision,
        submittedEvidence: c.submittedEvidence,
        evidenceAssessment: {
          overallStatus: c.evidenceAssessment?.overallStatus,
          arbitrationRecommendation: c.evidenceAssessment?.arbitrationRecommendation,
          summary: c.evidenceAssessment?.summary,
        },
        finderReviewMessage: c.finderReviewMessage || '',
        custodyState: found?.custody?.state || 'UNKNOWN',
        isApprovedForPickup: Boolean(isApprovedOwner && found?.custody?.state === 'AUTHORIZED'),
        foundOverview: found ? `${found.category} near ${found.location}` : 'Found item',
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      };
    });

    return res.json({ data: { claims: safeClaims }, error: null });
  } catch (err) {
    return next(err);
  }
});

export default router;
