import express from 'express';
import { protect } from '../middleware/auth';
import { rewardAdCredits } from '../controllers/creditController';

const router = express.Router();

router.use(protect);

router.post('/reward', rewardAdCredits);

export default router;
