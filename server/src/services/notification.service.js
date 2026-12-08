import { Notification } from '../models/Notification.js';
import { HttpError } from '../middleware/error.js';

export async function getUserNotifications(user) {
  return Notification.find({
    recipientId: user._id,
    campusId: user.campusId,
  })
    .sort({ createdAt: -1 })
    .limit(50);
}

export async function markNotificationRead({ notificationId, user }) {
  const updated = await Notification.findOneAndUpdate(
    { _id: notificationId, recipientId: user._id, campusId: user.campusId },
    { $set: { readAt: new Date() } },
    { new: true }
  );
  if (!updated) throw new HttpError(404, 'Notification not found');
  return updated;
}
