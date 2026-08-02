import { Response, NextFunction } from 'express';
import User from '../models/User';
import { AuthRequest } from './auth';

const TRIAL_DURATION_MS = 72 * 60 * 60 * 1000;

const checkTrialStatus = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = req.user!;

    if (!user.trialActive) {
      next();
      return;
    }

    if (user.isPremium) {
      next();
      return;
    }

    if (user.trialStartDate) {
      const elapsed = Date.now() - new Date(user.trialStartDate).getTime();
      if (elapsed >= TRIAL_DURATION_MS) {
        user.trialActive = false;
        await user.save();
      }
    }

    next();
  } catch (error) {
    console.error('checkTrialStatus error:', error);
    next();
  }
};

export default checkTrialStatus;
