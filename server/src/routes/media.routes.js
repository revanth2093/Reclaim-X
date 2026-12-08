import { Router } from 'express';
import path from 'node:path';
import { authenticate } from '../middleware/auth.js';
import { Report } from '../models/Report.js';
import { HttpError } from '../middleware/error.js';
import { openPrivateMediaStream } from '../services/private-media.service.js';

const router = Router();

const SAFE_UUID_RE = /^[a-f0-9-]{16,64}$/i;

router.get('/:id', authenticate, async (req, res, next) => {
  try {
    const mediaId = req.params.id;
    if (!SAFE_UUID_RE.test(mediaId)) {
      throw new HttpError(400, 'Invalid media identifier');
    }

    const report = await Report.findOne({
      'imageRefs.mediaId': mediaId,
      campusId: req.user.campusId,
    });
    if (!report) {
      throw new HttpError(404, 'Media not found');
    }

    // Strict authorization: ONLY original uploader or campus admin! Never claimants or other students.
    const isUploader = report.userId.toString() === req.user._id.toString();
    if (!isUploader && req.user.role !== 'admin') {
      throw new HttpError(403, 'Forbidden: claimants cannot view raw uploaded item photos');
    }

    const ref = report.imageRefs.find((r) => r.mediaId === mediaId);
    if (!ref) throw new HttpError(404, 'Media reference missing');

    const safeFilename = path.basename(ref.filename);
    const mediaStream = await openPrivateMediaStream(safeFilename);
    if (!mediaStream) throw new HttpError(404, 'Media file missing from private storage');
    res.setHeader('Content-Type', ref.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    mediaStream.once('error', (err) => {
      if (res.headersSent) res.destroy(err);
      else next(err);
    });
    return mediaStream.pipe(res);
  } catch (err) {
    return next(err);
  }
});

export default router;
