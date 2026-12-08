import { Notification } from '../../models/Notification.js';

export async function createSafeNotification({
  recipientId,
  campusId,
  type,
  safeMessage,
  investigationId = null,
  reportId = null,
  claimId = null,
  eventKey,
}) {
  if (!recipientId || !eventKey) return null;
  try {
    return await Notification.findOneAndUpdate(
      { eventKey },
      {
        $setOnInsert: {
          recipientId,
          campusId,
          type,
          safeMessage: String(safeMessage || '').slice(0, 480),
          investigationId,
          reportId,
          claimId,
          eventKey,
        },
      },
      { upsert: true, new: true }
    );
  } catch (err) {
    if (err.code === 11000) {
      return Notification.findOne({ eventKey });
    }
    throw err;
  }
}
