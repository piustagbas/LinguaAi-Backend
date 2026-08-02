import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth';

const TRIAL_DURATION_MS = 48 * 60 * 60 * 1000;

const checkPremiumFeature = (req: AuthRequest, res: Response, next: NextFunction): void => {
  const user = req.user!;

  if (user.isPremium) {
    next();
    return;
  }

  if (user.trialActive && user.trialStartDate) {
    const elapsed = Date.now() - new Date(user.trialStartDate).getTime();
    if (elapsed < TRIAL_DURATION_MS) {
      next();
      return;
    }
  }

  res.status(403).json({
    status: 'error',
    message: 'PREMIUM_REQUIRED',
  });
};

export default checkPremiumFeature;
