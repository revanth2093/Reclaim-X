import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { apiWriteLimiter } from '../middleware/rateLimit.js';
import { handleImageUpload } from '../middleware/upload.js';
import { validateBody } from '../middleware/validate.js';
import { createReportSchema } from '../schemas/report.schema.js';
import { Report } from '../models/Report.js';
import {
  createReport,
  getAuthorizedReport,
  retryReportAnalysis,
  sanitizeReportForOwner,
} from '../services/report.service.js';

const router = Router();

router.post(
  '/',
  authenticate,
  apiWriteLimiter,
  handleImageUpload,
  validateBody(createReportSchema),
  async (req, res, next) => {
    try {
      const result = await createReport({
        user: req.user,
        data: req.validatedBody,
        mediaList: req.validatedMedia || [],
      });
      return res.status(201).json({ data: result, error: null });
    } catch (err) {
      return next(err);
    }
  }
);

router.get('/mine', authenticate, async (req, res, next) => {
  try {
    const reports = await Report.find({
      userId: req.user._id,
      campusId: req.user.campusId,
    }).sort({ createdAt: -1 });
    return res.json({
      data: { reports: reports.map(sanitizeReportForOwner) },
      error: null,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', authenticate, async (req, res, next) => {
  try {
    const report = await getAuthorizedReport({ reportId: req.params.id, user: req.user });
    return res.json({ data: { report }, error: null });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/retry-analysis', authenticate, apiWriteLimiter, async (req, res, next) => {
  try {
    const result = await retryReportAnalysis({ reportId: req.params.id, user: req.user });
    return res.json({ data: result, error: null });
  } catch (err) {
    return next(err);
  }
});

export default router;
