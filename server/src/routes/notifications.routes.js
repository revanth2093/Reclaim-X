import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { getUserNotifications, markNotificationRead } from '../services/notification.service.js';

const router = Router();

router.get('/', authenticate, async (req, res, next) => {
  try {
    const notifications = await getUserNotifications(req.user);
    return res.json({ data: { notifications }, error: null });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/read', authenticate, async (req, res, next) => {
  try {
    const notification = await markNotificationRead({
      notificationId: req.params.id,
      user: req.user,
    });
    return res.json({ data: { notification }, error: null });
  } catch (err) {
    return next(err);
  }
});

export default router;
