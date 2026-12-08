import multer from 'multer';
import crypto from 'node:crypto';
import path from 'node:path';
import { savePrivateMedia, deletePrivateMedia } from '../services/private-media.service.js';
import { logger } from '../utils/logger.js';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 3,
  },
});

export function detectImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: '.jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: '.png' };
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', ext: '.webp' };
  }

  return null;
}

export const handleImageUpload = [
  (req, res, next) => {
    upload.array('images', 3)(req, res, (err) => {
      if (err) {
        return res.status(400).json({ data: null, error: err.message || 'Invalid file upload' });
      }
      return next();
    });
  },
  async (req, res, next) => {
    try {
      const files = req.files || [];
      if (files.length === 0) {
        req.validatedMedia = [];
        return next();
      }

      const validatedFiles = [];
      for (const file of files) {
        const detected = detectImageMime(file.buffer);
        if (!detected) {
          return res.status(400).json({
            data: null,
            error: 'Unsupported or corrupted image file. Only valid JPEG, PNG, and WebP up to 5MB are allowed.',
          });
        }
        const mediaId = crypto.randomUUID();
        const filename = `${mediaId}${detected.ext}`;
        validatedFiles.push({
          mediaId,
          filename,
          originalName: path.basename(file.originalname || filename).slice(0, 120),
          mimeType: detected.mimeType,
          size: file.size,
          buffer: file.buffer,
        });
      }

      const saved = [];
      try {
        for (const item of validatedFiles) {
          await savePrivateMedia(item);
          saved.push(item);
        }
      } catch (storageError) {
        const cleanupResults = await Promise.allSettled(
          validatedFiles.map((item) => deletePrivateMedia(item.filename))
        );
        for (const result of cleanupResults) {
          if (result.status === 'rejected') {
            logger.error('Failed to clean up partially stored upload', {
              error: result.reason.message,
            });
          }
        }
        throw storageError;
      }

      req.validatedMedia = saved;
      return next();
    } catch (err) {
      return next(err);
    }
  },
];
