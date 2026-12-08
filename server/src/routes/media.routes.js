import { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { authenticate } from '../middleware/auth.js';
import { Report } from '../models/Report.js';
import { env } from '../config/env.js';
import { getGridFSBucket } from '../config/db.js';
import { HttpError } from '../middleware/error.js';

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

    res.setHeader('Content-Type', ref.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const bucket = getGridFSBucket();
    const [storedFile] = await bucket.find({ filename: ref.filename }).sort({ uploadDate: -1 }).limit(1).toArray();
    if (storedFile) {
      return await pipeline(bucket.openDownloadStream(storedFile._id), res);
    }

    // Read legacy local uploads for existing local installations; new uploads always use GridFS.
    const safeFilename = path.basename(ref.filename);
    const fullPath = path.resolve(env.privateUploadsDir, safeFilename);
    if (!fullPath.startsWith(`${path.resolve(env.privateUploadsDir)}${path.sep}`)) {
      throw new HttpError(400, 'Invalid media path');
    }
    await fs.access(fullPath);
    return await pipeline((await import('node:fs')).createReadStream(fullPath), res);
  } catch (err) {
    if (res.headersSent) return res.destroy(err);
    if (err.code === 'ENOENT' || err.code === 'FileNotFound') {
      return next(new HttpError(404, 'Media file missing from private storage'));
    }
    return next(err);
  }
});

export default router;
