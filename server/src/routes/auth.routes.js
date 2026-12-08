import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { loginUser, signupStudent } from '../services/auth.service.js';

const router = Router();

router.post('/signup', authLimiter, async (req, res, next) => {
  try {
    const result = await signupStudent(req.body || {});
    return res.status(201).json({ data: result, error: null });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const result = await loginUser(req.body || {});
    return res.status(200).json({ data: result, error: null });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', authenticate, (req, res) => {
  return res.json({ data: { user: req.user.toSafeJSON() }, error: null });
});

export default router;
