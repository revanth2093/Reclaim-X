import { Investigation } from '../models/Investigation.js';
import { Report } from '../models/Report.js';
import { analyzeReportAttributes, runInvestigationCycle } from '../agents/orchestrator.js';
import { generateRunToken } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';
import { env } from '../config/env.js';

// Longer than the maximum Vercel request lifetime so a crashed invocation is not raced;
// persisted leases let another invocation reclaim the work after expiry.
const LEASE_DURATION_MS = env.isServerless ? 2 * 60 * 1000 : 45 * 1000;
const POLL_INTERVAL_MS = 1800;

let workerTimer = null;
let workerStarted = false;
let acceptsTicks = true;
let activeTickPromise = null;

export async function wakeCompatibleInvestigationsForFoundReport(foundReport) {
  if (!foundReport || foundReport.type !== 'FOUND') return 0;

  const allowedCategories =
    foundReport.category && foundReport.category !== 'unknown'
      ? [foundReport.category, 'unknown']
      : undefined;

  const filter = {
    type: 'LOST',
    campusId: foundReport.campusId,
    state: { $in: ['OPEN', 'WAITING_MATCH', 'WAITING_EVIDENCE', 'CANDIDATE_FOUND'] },
    userId: { $ne: foundReport.userId },
  };
  if (allowedCategories) filter.category = { $in: allowedCategories };

  const matchingLostReports = await Report.find(filter).select('_id').limit(50);
  if (matchingLostReports.length === 0) return 0;

  const lostIds = matchingLostReports.map((r) => r._id);
  const res = await Investigation.updateMany(
    {
      lostReportId: { $in: lostIds },
      status: { $nin: ['AUTHORIZED', 'RECOVERED'] },
    },
    {
      $inc: { evidenceRevision: 1 },
      $set: { jobStatus: 'QUEUED' },
    }
  );
  return res.modifiedCount || 0;
}

export async function processPendingJobsOnce() {
  if (!acceptsTicks) return 0;
  if (activeTickPromise) return activeTickPromise;

  const tickPromise = runPendingJobsTick();
  activeTickPromise = tickPromise;
  try {
    return await tickPromise;
  } finally {
    if (activeTickPromise === tickPromise) activeTickPromise = null;
  }
}

async function runPendingJobsTick() {
  const now = new Date();
  const maxFoundReports = env.isServerless ? 1 : 3;
  const maxInvestigations = env.isServerless ? 1 : 4;

  // Pending report analysis is durable in MongoDB and will be retried on later cron ticks.
  const pendingFoundReports = await Report.find({
    type: 'FOUND',
    'analysisStatus.status': 'PENDING',
    state: { $nin: ['RECOVERED', 'CLOSED'] },
  }).limit(maxFoundReports);

  for (const found of pendingFoundReports) {
    try {
      const { report: analyzed } = await analyzeReportAttributes(found);
      await wakeCompatibleInvestigationsForFoundReport(analyzed);
    } catch (err) {
      logger.error('Failed analyzing FOUND report in worker', {
        reportId: found._id.toString(),
        error: err.message,
      });
    }
  }

  // Atomic DB lease/CAS keeps concurrent invocations from processing the same revision.
  let processedCount = 0;
  for (let i = 0; i < maxInvestigations; i += 1) {
    const runToken = generateRunToken();
    const leaseUntil = new Date(Date.now() + LEASE_DURATION_MS);

    const inv = await Investigation.findOneAndUpdate(
      {
        $expr: { $lt: ['$processedRevision', '$evidenceRevision'] },
        status: { $nin: ['AUTHORIZED', 'RECOVERED'] },
        $or: [
          { jobStatus: { $in: ['QUEUED', 'IDLE'] } },
          { jobStatus: 'PROCESSING', leaseUntil: { $lt: now } },
        ],
      },
      {
        $set: {
          jobStatus: 'PROCESSING',
          leaseUntil,
          runToken,
        },
      },
      { new: true, sort: { updatedAt: 1 } }
    );

    if (!inv) break;

    const targetRevision = inv.evidenceRevision;
    try {
      await runInvestigationCycle(inv._id);

      const latest = await Investigation.findOne({ _id: inv._id, runToken });
      if (latest) {
        const hasNewerWork = latest.evidenceRevision > targetRevision;
        await Investigation.updateOne(
          { _id: inv._id, runToken },
          {
            $set: {
              processedRevision: targetRevision,
              jobStatus: hasNewerWork ? 'QUEUED' : 'IDLE',
              leaseUntil: null,
              runToken: null,
              lastError: null,
            },
          }
        );
      }
      processedCount += 1;
    } catch (err) {
      logger.error('Investigation cycle error', {
        investigationId: inv._id.toString(),
        error: err.message,
      });
      await Investigation.updateOne(
        { _id: inv._id, runToken },
        {
          $set: {
            jobStatus: 'FAILED',
            leaseUntil: null,
            runToken: null,
            lastError: err.message,
          },
          $inc: { retryCount: 1 },
        }
      );
    }
  }

  return processedCount;
}

export function startInvestigationWorker() {
  if (env.isServerless || workerStarted) return;
  workerStarted = true;
  acceptsTicks = true;

  const scheduleNextTick = () => {
    if (!workerStarted) return;
    workerTimer = setTimeout(async () => {
      workerTimer = null;
      if (!workerStarted) return;
      try {
        await processPendingJobsOnce();
      } catch (err) {
        logger.error('Worker tick error', { error: err.message });
      }
      scheduleNextTick();
    }, POLL_INTERVAL_MS);
    workerTimer.unref?.();
  };

  scheduleNextTick();
  logger.info('Durable investigation worker started');
}

export async function stopInvestigationWorker() {
  workerStarted = false;
  acceptsTicks = false;
  if (workerTimer) {
    clearTimeout(workerTimer);
    workerTimer = null;
  }
  if (activeTickPromise) await activeTickPromise;
  logger.info('Durable investigation worker stopped');
}
