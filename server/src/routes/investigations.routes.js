import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { apiWriteLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import { answerQuestionSchema } from '../schemas/report.schema.js';
import { Investigation } from '../models/Investigation.js';
import { AgentEvent } from '../models/AgentEvent.js';
import { Report } from '../models/Report.js';
import { HttpError } from '../middleware/error.js';
import {
  getFinderPendingQuestions,
  sanitizeReportForOwner,
  submitInvestigationAnswer,
} from '../services/report.service.js';
import { processPendingJobsOnce } from '../services/job.service.js';

const router = Router();

function sanitizeInvestigationForUser(inv, user) {
  const isOwner = inv.userId.toString() === user._id.toString();
  const isAdmin = user.role === 'admin';
  const obj = inv.toObject ? inv.toObject() : { ...inv };

  // Strip internal job lease tokens
  delete obj.runToken;
  delete obj.leaseUntil;

  // Filter questions so owner only sees OWNER questions, finder only sees FINDER questions for their own found report
  if (!isAdmin) {
    obj.pendingQuestions = (obj.pendingQuestions || []).filter((q) =>
      isOwner ? q.targetRole === 'OWNER' : false
    );
  }
  return obj;
}

router.get('/mine', authenticate, async (req, res, next) => {
  try {
    const investigations = await Investigation.find({
      userId: req.user._id,
      campusId: req.user.campusId,
    })
      .populate('lostReportId')
      .sort({ updatedAt: -1 });

    const formatted = investigations.map((inv) => {
      const safeInv = sanitizeInvestigationForUser(inv, req.user);
      if (safeInv.lostReportId) {
        safeInv.lostReport = sanitizeReportForOwner(safeInv.lostReportId);
        safeInv.lostReportId = safeInv.lostReport._id;
      }
      return safeInv;
    });

    return res.json({ data: { investigations: formatted }, error: null });
  } catch (err) {
    return next(err);
  }
});

router.get('/finder-questions', authenticate, async (req, res, next) => {
  try {
    const questions = await getFinderPendingQuestions(req.user);
    return res.json({ data: { questions }, error: null });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', authenticate, async (req, res, next) => {
  try {
    const inv = await Investigation.findOne({
      _id: req.params.id,
      campusId: req.user.campusId,
    });
    if (!inv) throw new HttpError(404, 'Investigation not found');

    const isOwner = inv.userId.toString() === req.user._id.toString();
    if (!isOwner && req.user.role !== 'admin') {
      throw new HttpError(403, 'Not authorized to access this investigation');
    }

    const lostReport = await Report.findById(inv.lostReportId);
    const safeInv = sanitizeInvestigationForUser(inv, req.user);

    return res.json({
      data: {
        investigation: safeInv,
        lostReport: lostReport ? sanitizeReportForOwner(lostReport) : null,
      },
      error: null,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/events', authenticate, async (req, res, next) => {
  try {
    const inv = await Investigation.findOne({
      _id: req.params.id,
      campusId: req.user.campusId,
    });
    if (!inv) throw new HttpError(404, 'Investigation not found');

    const isOwner = inv.userId.toString() === req.user._id.toString();
    if (!isOwner && req.user.role !== 'admin') {
      throw new HttpError(403, 'Not authorized to view agent timeline for this investigation');
    }

    const events = await AgentEvent.find({
      investigationId: inv._id,
      campusId: req.user.campusId,
    }).sort({ createdAt: 1 });

    return res.json({ data: { events }, error: null });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/:id/answers',
  authenticate,
  apiWriteLimiter,
  validateBody(answerQuestionSchema),
  async (req, res, next) => {
    try {
      const inv = await submitInvestigationAnswer({
        investigationId: req.params.id,
        user: req.user,
        questionId: req.validatedBody.questionId,
        answer: req.validatedBody.answer,
      });
      return res.json({ data: { investigation: sanitizeInvestigationForUser(inv, req.user) }, error: null });
    } catch (err) {
      return next(err);
    }
  }
);

router.post('/:id/run-tick', authenticate, apiWriteLimiter, async (req, res, next) => {
  try {
    const inv = await Investigation.findOne({ _id: req.params.id, campusId: req.user.campusId });
    if (!inv) throw new HttpError(404, 'Investigation not found');
    if (inv.userId.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      throw new HttpError(403, 'Forbidden');
    }
    const processed = await processPendingJobsOnce();
    return res.json({ data: { processed }, error: null });
  } catch (err) {
    return next(err);
  }
});

export default router;
