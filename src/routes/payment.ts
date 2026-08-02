import express from 'express';
import { body } from 'express-validator';
import { protect } from '../middleware/auth';
import {
  getCreditPackages,
  createStripePayment,
  confirmStripe,
  createCryptoPayment,
  confirmCryptoPayment,
  subscribePremium,
  getSubscriptionStatus,
  stripeWebhook,
} from '../controllers/paymentController';

const router = express.Router();

router.get('/packages', protect, getCreditPackages);

router.post('/stripe', protect, [
  body('type').isIn(['credits', 'premium']).withMessage('Type must be credits or premium'),
], createStripePayment);

router.post('/stripe/confirm', protect, [
  body('paymentIntentId').notEmpty().withMessage('Payment intent ID is required'),
], confirmStripe);

router.post('/crypto', protect, [
  body('type').isIn(['credits', 'premium']).withMessage('Type must be credits or premium'),
], createCryptoPayment);

router.post('/crypto/confirm', protect, [
  body('chargeId').notEmpty().withMessage('Charge ID is required'),
], confirmCryptoPayment);

router.post('/stripe-webhook', stripeWebhook);

router.post('/subscribe', protect, subscribePremium);
router.get('/status', protect, getSubscriptionStatus);

export default router;
