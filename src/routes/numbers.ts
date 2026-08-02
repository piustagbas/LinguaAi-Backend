import express from 'express';
import { body } from 'express-validator';
import { protect } from '../middleware/auth';
import checkPremiumFeature from '../middleware/checkPremiumFeature';
import {
  getAvailableNumbers,
  addNumber,
  switchNumber,
  removeNumber,
  getMyNumbers,
} from '../controllers/numberController';

const router = express.Router();

router.use(protect);

router.get('/available', getAvailableNumbers);
router.get('/mine', getMyNumbers);

router.post('/add', [
  body('phoneNumber').notEmpty().withMessage('Phone number is required'),
], addNumber);

router.post('/switch', [
  body('phoneNumber').notEmpty().withMessage('Phone number is required'),
], switchNumber);

router.post('/remove', checkPremiumFeature, [
  body('phoneNumber').notEmpty().withMessage('Phone number is required'),
], removeNumber);

export default router;
