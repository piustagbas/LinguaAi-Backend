import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import User from '../models/User';
import Transaction from '../models/Transaction';
import {
  purchaseCreditsStripe,
  purchasePremiumStripe,
  confirmStripePayment,
  createCryptoCharge,
  verifyCoinbaseCharge,
  CREDIT_PACKAGES,
  PREMIUM_PRICE,
} from '../services/paymentService';

export const getCreditPackages = async (_req: AuthRequest, res: Response): Promise<void> => {
  res.status(200).json({
    status: 'success',
    data: {
      packages: CREDIT_PACKAGES,
      premiumPrice: PREMIUM_PRICE,
    },
  });
};

export const createStripePayment = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { packageId, type } = req.body;
    const userId = (req.user!._id as any).toString();

    let result;
    if (type === 'premium') {
      result = await purchasePremiumStripe(userId);
    } else {
      result = await purchaseCreditsStripe(userId, packageId);
    }

    if (!result.success) {
      res.status(400).json({ status: 'error', message: result.error });
      return;
    }

    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'An error occurred';
    res.status(500).json({ status: 'error', message });
  }
};

export const confirmStripe = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { paymentIntentId } = req.body;
    const user = req.user!;

    const { confirmed, metadata } = await confirmStripePayment(paymentIntentId);

    if (!confirmed) {
      res.status(400).json({ status: 'error', message: 'Payment not confirmed' });
      return;
    }

    await Transaction.findOneAndUpdate(
      { paymentId: paymentIntentId },
      { status: 'completed' },
    );

    if (metadata.type === 'premium_purchase') {
      user.isPremium = true;
      user.trialActive = false;
      user.premiumUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      await user.save();
    } else if (metadata.type === 'credit_purchase' && metadata.credits) {
      user.credits += parseInt(metadata.credits);
      await user.save();
    }

    res.status(200).json({
      status: 'success',
      message: 'Payment confirmed',
      data: { credits: user.credits, isPremium: user.isPremium },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const createCryptoPayment = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { type, packageId } = req.body;
    const userId = (req.user!._id as any).toString();

    const { chargeUrl, chargeId } = await createCryptoCharge(userId, type, packageId);

    const description = type === 'premium'
      ? 'Premium subscription (crypto)'
      : `Credit package ${packageId} (crypto)`;

    await Transaction.create({
      userId,
      type: 'crypto',
      amount: type === 'premium' ? PREMIUM_PRICE : CREDIT_PACKAGES[packageId]?.price || 4.99,
      status: 'pending',
      description,
      paymentId: chargeId,
    });

    res.status(200).json({
      status: 'success',
      data: { chargeUrl, chargeId },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const confirmCryptoPayment = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { chargeId } = req.body;
    const user = req.user!;

    const { confirmed, metadata } = await verifyCoinbaseCharge(chargeId);

    if (!confirmed) {
      res.status(400).json({ status: 'error', message: 'Payment not confirmed on blockchain' });
      return;
    }

    await Transaction.findOneAndUpdate(
      { paymentId: chargeId },
      { status: 'completed' },
    );

    if (metadata.type === 'premium') {
      user.isPremium = true;
      user.trialActive = false;
    } else if (metadata.type === 'credits') {
      const pkg = CREDIT_PACKAGES[parseInt(metadata.packageId) || 0];
      if (pkg) user.credits += pkg.credits;
    }

    await user.save();

    res.status(200).json({
      status: 'success',
      message: 'Crypto payment confirmed',
      data: { credits: user.credits, isPremium: user.isPremium },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const subscribePremium = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;

    if (user.isPremium && user.premiumUntil && user.premiumUntil > new Date()) {
      res.status(400).json({
        status: 'error',
        message: 'You are already premium until ' + user.premiumUntil.toISOString().split('T')[0],
      });
      return;
    }

    // In production, this would process Stripe/crypto payment first.
    // For now, we activate premium directly for testing.
    user.isPremium = true;
    user.trialActive = false;
    user.premiumUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await user.save();

    res.status(200).json({
      status: 'success',
      message: 'Premium activated for 30 days',
      data: {
        premiumUntil: user.premiumUntil,
        isPremium: true,
      },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const getSubscriptionStatus = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    let trialRemaining = 0;
    let premiumRemaining = 0;

    if (user.trialActive && user.trialStartDate) {
      const elapsed = Date.now() - new Date(user.trialStartDate).getTime();
      trialRemaining = Math.max(0, 72 * 60 * 60 * 1000 - elapsed);
    }

    if (user.isPremium && user.premiumUntil) {
      premiumRemaining = Math.max(0, user.premiumUntil.getTime() - Date.now());
    }

    res.status(200).json({
      status: 'success',
      data: {
        trialActive: user.trialActive && trialRemaining > 0,
        trialRemainingMs: trialRemaining,
        isPremium: user.isPremium && premiumRemaining > 0,
        premiumUntil: user.premiumUntil,
        premiumRemainingMs: premiumRemaining,
        credits: user.credits,
        numbers: user.numbers,
      },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const stripeWebhook = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const event: any = req.body;

    if (event.type === 'payment_intent.succeeded') {
      const paymentIntent: any = event.data.object;
      const { userId, type, credits } = paymentIntent.metadata || {};

      if (userId) {
        await Transaction.findOneAndUpdate(
          { paymentId: paymentIntent.id },
          { status: 'completed' },
        );

        const user = await User.findById(userId);
        if (user) {
          if (type === 'premium_purchase') {
            user.isPremium = true;
            user.trialActive = false;
          } else if (type === 'credit_purchase' && credits) {
            user.credits += parseInt(credits);
          }
          await user.save();
        }
      }
    }

    res.status(200).json({ received: true });
  } catch (error: any) {
    console.error('Webhook error:', error);
    res.status(500).json({ status: 'error', message: error.message });
  }
};
