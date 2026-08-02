import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import Transaction from '../models/Transaction';

export const getCredits = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    res.status(200).json({
      status: 'success',
      data: {
        credits: user.credits,
        isPremium: user.isPremium,
        trialActive: user.trialActive,
        trialStartDate: user.trialStartDate,
      },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const getTransactionHistory = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    const transactions = await Transaction.find({ userId: req.user!._id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Transaction.countDocuments({ userId: req.user!._id });

    res.status(200).json({
      status: 'success',
      data: {
        transactions,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const rewardAdCredits = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const rewardAmount = 0.02;

    user.credits = Math.round((user.credits + rewardAmount) * 1000) / 1000;

    await Transaction.create({
      userId: user._id,
      type: 'ad_reward',
      amount: rewardAmount,
      creditsBefore: user.credits - rewardAmount,
      creditsAfter: user.credits,
      description: 'Ad reward',
    });

    await user.save();

    res.status(200).json({
      status: 'success',
      message: `Earned ${rewardAmount} credits`,
      data: { credits: user.credits },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};
