import { Request, Response } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import appleSignin from 'apple-signin-auth';
import User, { IUser } from '../models/User';
import { AuthRequest } from '../middleware/auth';
import { sendOTPEmail, sendPasswordResetEmail, sendWelcomeEmail } from '../utils/emailService';

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

// In-memory store for OAuth state values (browser-based flow)
const oauthStateStore = new Map<string, { callbackUrl: string; createdAt: Date }>();

setInterval(() => {
  const now = Date.now();
  for (const [key, value] of oauthStateStore) {
    if (now - value.createdAt.getTime() > 10 * 60 * 1000) {
      oauthStateStore.delete(key);
    }
  }
}, 5 * 60 * 1000);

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
        credits: user.credits,
        isVerified: user.isVerified,
        preferredLanguages: user.preferredLanguages,
        numbers: user.numbers,
        activeNumber: user.activeNumber,
        trialActive: user.trialActive,
        trialStartDate: user.trialStartDate,
        isPremium: user.isPremium,
        isAdmin: !!(user as any).isAdmin,
        policiesAccepted: !!(user as any).policiesAccepted,
        policyVersionAccepted: (user as any).policyVersionAccepted,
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

    // Assign real Twilio trial/trunk number (no fake virtual numbers)
    const twilioNumber = process.env.TWILIO_PHONE_NUMBER?.trim();
    const numbers = twilioNumber ? [twilioNumber] : [];

    const user = await User.create({
      name,
      email,
      password,
      phone,
      otp: generateOTP(),
      otpExpires: new Date(Date.now() + 10 * 60 * 1000),
      trialStartDate: new Date(),
      trialActive: true,
      credits: 0,
      numbers,
      activeNumber: twilioNumber || undefined,
    });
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
    }).select('+otp +otpExpires');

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

    if (user.numbers.length > 0) {
      res.status(400).json({
        status: 'error',
        message: 'User already has a number. Use /api/numbers/add to add more.',
      });
      return;
    }

    const voipNumber = process.env.TWILIO_PHONE_NUMBER?.trim();
    if (!voipNumber) {
      res.status(500).json({
        status: 'error',
        message: 'TWILIO_PHONE_NUMBER is not configured',
      });
      return;
    }

    user.numbers = [voipNumber];
    user.activeNumber = voipNumber;
    await user.save();

    res.status(200).json({
      status: 'success',
      message: 'Twilio number assigned successfully',
      data: {
        numbers: user.numbers,
        activeNumber: user.activeNumber,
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
    }).select('+resetCode +resetCodeExpires');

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

// @desc    Google Sign In
// @route   POST /api/auth/google
// @access  Public
export const googleSignIn = async (req: Request, res: Response): Promise<void> => {
  try {
    const { idToken } = req.body;

    if (!idToken) {
      res.status(400).json({ status: 'error', message: 'ID Token is required' });
      return;
    }

    const ticket = await googleClient.verifyIdToken({
      idToken,
      audience: [
        process.env.GOOGLE_CLIENT_ID!,
        process.env.GOOGLE_CLIENT_ID_IOS!,
        process.env.GOOGLE_CLIENT_ID_ANDROID!,
      ].filter(Boolean),
    });

    const payload = ticket.getPayload();
    if (!payload || !payload.email) {
      res.status(400).json({ status: 'error', message: 'Invalid Google token' });
      return;
    }

    const { sub: googleId, email, name, picture } = payload;

    let user = await User.findOne({ 
      $or: [{ googleId }, { email: email.toLowerCase() }] 
    });

    if (user) {
      if (user.authProvider !== 'google') {
        res.status(400).json({
          status: 'error',
          message: 'An account with this email already exists. Please sign in with your email and password.',
        });
        return;
      }
    } else {
      user = await User.create({
        name: name || email.split('@')[0],
        email: email.toLowerCase(),
        googleId,
        authProvider: 'google',
        isVerified: true,
        trialStartDate: new Date(),
        trialActive: true,
        credits: 0,
        numbers: process.env.TWILIO_PHONE_NUMBER?.trim() ? [process.env.TWILIO_PHONE_NUMBER.trim()] : [],
        activeNumber: process.env.TWILIO_PHONE_NUMBER?.trim() || undefined,
      });
      
      sendWelcomeEmail(user.email, user.name).catch(err => 
        console.error('Failed to send welcome email:', err)
      );
    }

    sendTokenResponse(user, 200, res);
  } catch (error: any) {
    console.error('Google Sign In error:', error);
    res.status(500).json({
      status: 'error',
      message: error.message || 'Internal server error',
    });
  }
};

// @desc    Google OAuth Redirect (browser-based flow for Expo Go)
// @route   GET /api/auth/google
// @access  Public
export const googleOAuthRedirect = async (req: Request, res: Response): Promise<void> => {
  try {
    const callbackUrl = req.query.callback as string;
    if (!callbackUrl) {
      res.status(400).json({ status: 'error', message: 'callback parameter is required' });
      return;
    }

    const clientId = process.env.GOOGLE_CLIENT_ID!;
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || `${process.env.SERVER_URL}/api/auth/google/callback`;
    const state = crypto.randomUUID();

    oauthStateStore.set(state, { callbackUrl, createdAt: new Date() });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'offline',
      state,
      prompt: 'select_account',
    });

    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  } catch (error: any) {
    console.error('Google OAuth redirect error:', error);
    res.status(500).json({ status: 'error', message: error.message || 'Internal server error' });
  }
};

// @desc    Google OAuth Callback (browser-based flow for Expo Go)
// @route   GET /api/auth/google/callback
// @access  Public
export const googleOAuthCallback = async (req: Request, res: Response): Promise<void> => {
  let appCallbackUrl: string | undefined;

  try {
    const { code, state } = req.query;
    if (!code || !state) {
      res.status(400).send('Missing code or state from Google OAuth');
      return;
    }

    const storedState = oauthStateStore.get(state as string);
    if (!storedState) {
      res.status(400).send('Invalid or expired OAuth state. Please try signing in again.');
      return;
    }
    appCallbackUrl = storedState.callbackUrl;
    oauthStateStore.delete(state as string);

    const clientId = process.env.GOOGLE_CLIENT_ID!;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET!;
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || `${process.env.SERVER_URL}/api/auth/google/callback`;

    if (!clientSecret) {
      console.error('GOOGLE_CLIENT_SECRET is not configured');
      res.redirect(`${appCallbackUrl}?error=${encodeURIComponent('Server not configured for Google OAuth')}`);
      return;
    }

    const oauth2Client = new OAuth2Client(clientId, clientSecret, redirectUri);
    const { tokens } = await oauth2Client.getToken(code as string);

    if (!tokens.id_token) {
      res.redirect(`${appCallbackUrl}?error=${encodeURIComponent('No ID token received from Google')}`);
      return;
    }

    const ticket = await oauth2Client.verifyIdToken({
      idToken: tokens.id_token,
      audience: clientId,
    });

    const payload = ticket.getPayload();
    if (!payload || !payload.email) {
      res.redirect(`${appCallbackUrl}?error=${encodeURIComponent('Invalid Google token')}`);
      return;
    }

    const { sub: googleId, email, name } = payload;

    let user = await User.findOne({
      $or: [{ googleId }, { email: email.toLowerCase() }]
    });

    if (user) {
      if (user.authProvider !== 'google') {
        res.redirect(`${appCallbackUrl}?error=${encodeURIComponent('An account with this email already exists. Please sign in with your email and password.')}`);
        return;
      }
    } else {
      user = await User.create({
        name: name || email.split('@')[0],
        email: email.toLowerCase(),
        googleId,
        authProvider: 'google',
        isVerified: true,
        trialStartDate: new Date(),
        trialActive: true,
        credits: 0,
        numbers: process.env.TWILIO_PHONE_NUMBER?.trim() ? [process.env.TWILIO_PHONE_NUMBER.trim()] : [],
        activeNumber: process.env.TWILIO_PHONE_NUMBER?.trim() || undefined,
      });

      sendWelcomeEmail(user.email, user.name).catch(err =>
        console.error('Failed to send welcome email:', err)
      );
    }

    const token = generateToken((user._id as any).toString());
    res.redirect(`${appCallbackUrl}?token=${token}`);
  } catch (error: any) {
    console.error('Google OAuth callback error:', error);
    const message = error?.message || 'Internal server error';
    if (appCallbackUrl) {
      res.redirect(`${appCallbackUrl}?error=${encodeURIComponent(message)}`);
    } else {
      res.status(500).json({ status: 'error', message });
    }
  }
};

// @desc    Apple Sign In
// @route   POST /api/auth/apple
// @access  Public
export const appleSignIn = async (req: Request, res: Response): Promise<void> => {
  try {
    const { identityToken, user: appleUser } = req.body;

    if (!identityToken) {
      res.status(400).json({ status: 'error', message: 'Identity Token is required' });
      return;
    }

    const appleIdToken = await appleSignin.verifyIdToken(identityToken, {
      audience: [process.env.APPLE_CLIENT_ID, 'host.exp.Exponent'].filter(Boolean),
      ignoreExpiration: false,
    });

    const { sub: appleId, email } = appleIdToken;

    let user = await User.findOne({ 
      $or: [{ appleId }, ...(email ? [{ email: email.toLowerCase() }] : [])] 
    });

    if (user) {
      if (user.authProvider !== 'apple') {
        res.status(400).json({
          status: 'error',
          message: 'An account with this email already exists. Please sign in with your email and password.',
        });
        return;
      }
    } else {
      const appleFullName = appleUser?.fullName;
      const name = appleFullName?.givenName
        ? `${appleFullName.givenName || ''} ${appleFullName.familyName || ''}`.trim()
        : (email ? email.split('@')[0] : 'Apple User');

      user = await User.create({
        name,
        email: email ? email.toLowerCase() : `${appleId}@apple-user.com`,
        appleId,
        authProvider: 'apple',
        isVerified: true,
        trialStartDate: new Date(),
        trialActive: true,
        credits: 0,
        numbers: process.env.TWILIO_PHONE_NUMBER?.trim() ? [process.env.TWILIO_PHONE_NUMBER.trim()] : [],
        activeNumber: process.env.TWILIO_PHONE_NUMBER?.trim() || undefined,
      });

      sendWelcomeEmail(user.email, user.name).catch(err => 
        console.error('Failed to send welcome email:', err)
      );
    }

    sendTokenResponse(user, 200, res);
  } catch (error: any) {
    console.error('Apple Sign In error:', error);
    res.status(500).json({
      status: 'error',
      message: error.message || 'Internal server error',
    });
  }
};
