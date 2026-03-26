import express from 'express';
import { protect } from '../middleware/auth';
import { getProfile, updateProfile } from '../controllers/userController';

const router = express.Router();

// All routes require authentication
router.use(protect);

router.get('/profile', getProfile);
router.put('/profile', updateProfile);

export default router;






