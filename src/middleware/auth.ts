import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import User, { IUser } from '../models/User';

export interface AuthRequest extends Request {
  user?: IUser;
}

export const protect = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    let token: string | undefined;

    // Check for token in Authorization header
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    }

    // Check for token in cookies (cookie-parser may be absent)
    if (!token && req.cookies?.token) {
      token = req.cookies.token;
    }

    if (!token) {
      res.status(401).json({
        status: 'error',
        message: 'Access denied. No token provided.',
      });
      return;
    }

    try {
      // Verify token
      const secret = process.env.JWT_SECRET;
      if (!secret) {
        res.status(500).json({
          status: 'error',
          message: 'JWT_SECRET is not defined',
        });
        return;
      }
      const decoded = jwt.verify(token, secret) as { id: string };
      
      // Get user from database
      const user = await User.findById(decoded.id).select('-password');
      
      if (!user) {
        res.status(401).json({
          status: 'error',
          message: 'Token is valid but user no longer exists.',
        });
        return;
      }

      if (!user.isVerified) {
        res.status(401).json({
          status: 'error',
          message: 'Please verify your email/phone before accessing this resource.',
        });
        return;
      }

      req.user = user;
      next();
    } catch (error) {
      res.status(401).json({
        status: 'error',
        message: 'Invalid token.',
      });
      return;
    }
  } catch (error) {
    console.error('Auth middleware error:', error);
    res.status(500).json({
      status: 'error',
      message: 'Internal server error.',
    });
  }
};

export const optionalAuth = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    let token: string | undefined;

    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (req.cookies?.token) {
      token = req.cookies.token;
    }

    if (token) {
      try {
        const secret = process.env.JWT_SECRET;
        if (secret) {
          const decoded = jwt.verify(token, secret) as { id: string };
          const user = await User.findById(decoded.id).select('-password');
          if (user) {
            req.user = user;
          }
        }
      } catch (error) {
        // Token is invalid, but we continue without user
      }
    }

    next();
  } catch (error) {
    next();
  }
};
