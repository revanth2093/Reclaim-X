import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { requireRole } from '../middleware/roles.js';
import { getAdminDisputes } from '../services/claim.service.js';

const router = Router();

router.use(authenticate, requireRole('admin'));

router.get('/disputes', async (req, res, next) => {
  try {
    const disputes = await getAdminDisputes(req.user);
    return res.json({ data: { disputes }, error: null });
  } catch (err) {
    return next(err);
  }
});

export default router;
