import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import User, { IUser } from '../models/User';
import { AuthRequest } from '../middleware/auth';
import { sendOTPEmail, sendPasswordResetEmail, sendWelcomeEmail } from '../utils/emailService';

// Generate JWT Token
const generateToken = (id: string): string => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not defined');
  }
  return jwt.sign({ id }, secret, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  } as jwt.SignOptions);
};

// Send token response
const sendTokenResponse = (user: IUser, statusCode: number, res: Response): void => {
  const token = generateToken((user._id as any).toString());

  const options = {
    expires: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
  };

  res.status(statusCode).cookie('token', token, options).json({
    status: 'success',
    token,
    data: {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        voipNumber: user.voipNumber,
        credits: user.credits,
        isVerified: user.isVerified,
        preferredLanguages: user.preferredLanguages,
      },
    },
  });
};

// Generate OTP
const generateOTP = (): string => {
  return Math.floor(100000 + Math.random() * 900000).toString();
};

// @desc    Register user
// @route   POST /api/auth/register
// @access  Public
export const register = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email, password, phone } = req.body;

    // Check if user exists
    const existingUser = await User.findOne({
      $or: [{ email }, ...(phone ? [{ phone }] : [])],
    });

    if (existingUser) {
      res.status(400).json({
        status: 'error',
        message: 'User already exists with this email or phone number',
      });
      return;
    }

    // Create user
    const user = await User.create({
      name,
      email,
      password,
      phone,
      otp: generateOTP(),
      otpExpires: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes
    });

    // Send OTP via email (non-blocking)
    sendOTPEmail(email, user.otp!, name).catch(err => 
      console.error('Failed to send OTP email:', err)
    );

    res.status(201).json({
      status: 'success',
      message: 'User registered successfully. Please check your email for the verification code.',
      data: {
        email: user.email,
        phone: user.phone,
      },
    });
  } catch (error: any) {
    console.error('Register error:', error);
    res.status(500).json({
      status: 'error',
      message: error.message || 'Internal server error',
    });
  }
};

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body;

    // Check if user exists
    const user = await User.findOne({ email }).select('+password');

    if (!user) {
      res.status(401).json({
        status: 'error',
        message: 'Invalid credentials',
      });
      return;
    }

    // Check if password matches
    const isMatch = await user.comparePassword(password);

    if (!isMatch) {
      res.status(401).json({
        status: 'error',
        message: 'Invalid credentials',
      });
      return;
    }

    // Check if user is verified
    if (!user.isVerified) {
      res.status(401).json({
        status: 'error',
        message: 'Please verify your email/phone before logging in',
      });
      return;
    }

    sendTokenResponse(user, 200, res);
  } catch (error: any) {
    console.error('Login error:', error);
    res.status(500).json({
      status: 'error',
      message: error.message || 'Internal server error',
    });
  }
};

// @desc    Verify OTP
// @route   POST /api/auth/verify-otp
// @access  Public
export const verifyOTP = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, otp } = req.body;

    const user = await User.findOne({
      email,
      otp,
      otpExpires: { $gt: new Date() },
    });

    if (!user) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid or expired OTP',
      });
      return;
    }

    // Mark user as verified and clear OTP
    user.isVerified = true;
    user.otp = undefined;
    user.otpExpires = undefined;
    await user.save();

    // Send welcome email (optional - don't wait for it)
    sendWelcomeEmail(user.email, user.name).catch(err => 
      console.error('Failed to send welcome email:', err)
    );

    res.status(200).json({
      status: 'success',
      message: 'Email verified successfully! Welcome to LinguaAICall.',
    });
  } catch (error: any) {
    console.error('Verify OTP error:', error);
    res.status(500).json({
      status: 'error',
      message: error.message || 'Internal server error',
    });
  }
};

// @desc    Resend OTP
// @route   POST /api/auth/resend-otp
// @access  Public
export const resendOTP = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email } = req.body;

    const user = await User.findOne({ email });

    if (!user) {
      res.status(404).json({
        status: 'error',
        message: 'User not found',
      });
      return;
    }

    if (user.isVerified) {
      res.status(400).json({
        status: 'error',
        message: 'User is already verified',
      });
      return;
    }

    // Generate new OTP
    user.otp = generateOTP();
    user.otpExpires = new Date(Date.now() + 10 * 60 * 1000);
    await user.save();

    // Send OTP via email
    try {
      await sendOTPEmail(email, user.otp, user.name);
    } catch (emailError) {
      console.error('Failed to send OTP email:', emailError);
    }

    res.status(200).json({
      status: 'success',
      message: 'Verification code sent to your email',
    });
  } catch (error: any) {
    console.error('Resend OTP error:', error);
    res.status(500).json({
      status: 'error',
      message: error.message || 'Internal server error',
    });
  }
};

// @desc    Assign VoIP number
// @route   POST /api/auth/assign-voip
// @access  Private
export const assignVoIPNumber = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;

    if (user.voipNumber) {
      res.status(400).json({
        status: 'error',
        message: 'User already has a VoIP number',
      });
      return;
    }

    // Generate unique VoIP number
    let voipNumber: string;
    let isUnique = false;

    while (!isUnique) {
      const areaCode = Math.floor(Math.random() * 900) + 100;
      const prefix = Math.floor(Math.random() * 900) + 100;
      const lineNumber = Math.floor(Math.random() * 9000) + 1000;
      voipNumber = `+1 (${areaCode}) ${prefix}-${lineNumber}`;
      
      const existingUser = await User.findOne({ voipNumber });
      if (!existingUser) {
        isUnique = true;
      }
    }

    user.voipNumber = voipNumber!;
    await user.save();

    res.status(200).json({
      status: 'success',
      message: 'VoIP number assigned successfully',
      data: {
        voipNumber: user.voipNumber,
      },
    });
  } catch (error: any) {
    console.error('Assign VoIP error:', error);
    res.status(500).json({
      status: 'error',
      message: error.message || 'Internal server error',
    });
  }
};

// @desc    Forgot password
// @route   POST /api/auth/forgot-password
// @access  Public
export const forgotPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email } = req.body;

    const user = await User.findOne({ email });

    if (!user) {
      res.status(404).json({
        status: 'error',
        message: 'User not found',
      });
      return;
    }

    // Generate 6-digit reset code valid for 10 minutes
    const code = generateOTP();
    user.resetCode = code;
    user.resetCodeExpires = new Date(Date.now() + 10 * 60 * 1000);
    await user.save();

    // Send reset code email
    try {
      await sendPasswordResetEmail(email, code, user.name);
    } catch (emailError) {
      console.error('Failed to send password reset email:', emailError);
    }

    res.status(200).json({
      status: 'success',
      message: 'Password reset code sent to your email',
    });
  } catch (error: any) {
    console.error('Forgot password error:', error);
    res.status(500).json({
      status: 'error',
      message: error.message || 'Internal server error',
    });
  }
};

// @desc    Reset password
// @route   POST /api/auth/reset-password
// @access  Public
export const resetPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, code, password } = req.body;

    const user = await User.findOne({
      email,
      resetCode: code,
      resetCodeExpires: { $gt: new Date() },
    });

    if (!user) {
      res.status(400).json({
        status: 'error',
      message: 'Invalid or expired reset code',
      });
      return;
    }

    // Update password
    user.password = password;
    user.resetCode = undefined as any;
    user.resetCodeExpires = undefined as any;
    await user.save();

    res.status(200).json({
      status: 'success',
      message: 'Password reset successfully',
    });
  } catch (error: any) {
    console.error('Reset password error:', error);
    res.status(500).json({
      status: 'error',
      message: error.message || 'Internal server error',
    });
  }
};
