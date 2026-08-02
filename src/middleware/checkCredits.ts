import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth';

const checkCredits = (req: AuthRequest, res: Response, next: NextFunction): void => {
  const user = req.user!;

  if (user.isPremium) {
    next();
    return;
  }

  // Allow calls during trial period
  if (user.trialActive && user.trialStartDate) {
    const elapsed = Date.now() - new Date(user.trialStartDate).getTime();
    const trialMs = 72 * 60 * 60 * 1000;
    if (elapsed < trialMs) {
      next();
      return;
    }
  }

  if (user.credits <= 0) {
    res.status(403).json({
      status: 'error',
      message: 'Your 72-hour trial has ended. Please subscribe for $3/month to keep using your number and making calls.',
    });
    return;
  }

  next();
};

export default checkCredits;
