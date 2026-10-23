import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth';

/**
 * Requires authenticated user with isAdmin === true,
 * or email listed in ADMIN_EMAILS env (comma-separated).
 */
export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ status: 'error', message: 'Authentication required.' });
      return;
    }

    const adminEmails = (process.env.ADMIN_EMAILS || '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);

    const isAdminFlag = !!(req.user as any).isAdmin;
    const emailOk = adminEmails.includes((req.user.email || '').toLowerCase());

    if (!isAdminFlag && !emailOk) {
      res.status(403).json({ status: 'error', message: 'Admin access required.' });
      return;
    }

    next();
  } catch (error) {
    console.error('requireAdmin error:', error);
    res.status(500).json({ status: 'error', message: 'Internal server error.' });
  }
};
