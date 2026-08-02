import express from 'express';
import { protect } from '../middleware/auth';
import { getCredits, getTransactionHistory } from '../controllers/creditController';

const router = express.Router();

router.use(protect);

router.get('/', getCredits);
router.get('/transactions', getTransactionHistory);

export default router;
