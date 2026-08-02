import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth';

const checkPremiumStatus = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      next();
      return;
    }

    if (user.isPremium && user.premiumUntil && user.premiumUntil < new Date()) {
      user.isPremium = false;
      user.premiumUntil = undefined;
      await user.save();
    }

    next();
  } catch (error) {
    next();
  }
};

export default checkPremiumStatus;
