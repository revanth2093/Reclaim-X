import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { env } from '../config/env.js';

const GRIDFS_BUCKET_NAME = 'privateMedia';

function getGridFsBucket() {
  const database = mongoose.connection.db;
  if (!database) {
    throw new Error('MongoDB must be connected before accessing private media.');
  }
  return new mongoose.mongo.GridFSBucket(database, { bucketName: GRIDFS_BUCKET_NAME });
}

function getLocalPath(filename) {
  return path.join(env.privateUploadsDir, path.basename(filename));
}

export async function savePrivateMedia({ filename, mimeType, buffer }) {
  if (!env.isVercel) {
    await fs.mkdir(env.privateUploadsDir, { recursive: true });
    await fs.writeFile(getLocalPath(filename), buffer);
    return;
  }

  const uploadStream = getGridFsBucket().openUploadStream(path.basename(filename), {
    metadata: { mimeType },
  });
  await new Promise((resolve, reject) => {
    uploadStream.once('error', reject);
    uploadStream.once('finish', resolve);
    uploadStream.end(buffer);
  });
}

export async function openPrivateMediaStream(filename) {
  if (env.isVercel) {
    const bucket = getGridFsBucket();
    const file = await bucket
      .find({ filename: path.basename(filename) })
      .sort({ uploadDate: -1 })
      .limit(1)
      .next();
    if (file) return bucket.openDownloadStream(file._id);
  }

  const localPath = getLocalPath(filename);
  try {
    await fs.access(localPath);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  return createReadStream(localPath);
}

export async function readPrivateMedia(filename) {
  const stream = await openPrivateMediaStream(filename);
  if (!stream) return null;

  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function deletePrivateMedia(filename) {
  if (env.isVercel) {
    const bucket = getGridFsBucket();
    const file = await bucket
      .find({ filename: path.basename(filename) })
      .sort({ uploadDate: -1 })
      .limit(1)
      .next();
    if (file) await bucket.delete(file._id);
    return;
  }

  try {
    await fs.unlink(getLocalPath(filename));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}
