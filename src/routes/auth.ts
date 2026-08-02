import express from 'express';
import { body } from 'express-validator';
import {
  register,
  login,
  verifyOTP,
  resendOTP,
  assignVoIPNumber,
  forgotPassword,
  resetPassword,
  googleSignIn,
  googleOAuthRedirect,
  googleOAuthCallback,
  appleSignIn,
} from '../controllers/authController';
import { protect } from '../middleware/auth';

const router = express.Router();

const registerValidation = [
  body('name').trim().isLength({ min: 2, max: 50 }).withMessage('Name must be between 2 and 50 characters'),
  body('email').isEmail().normalizeEmail().withMessage('Please provide a valid email'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
];

const loginValidation = [
  body('email').isEmail().normalizeEmail().withMessage('Please provide a valid email'),
  body('password').notEmpty().withMessage('Password is required'),
];

const otpValidation = [
  body('email').isEmail().normalizeEmail().withMessage('Please provide a valid email'),
  body('otp').isLength({ min: 6, max: 6 }).isNumeric().withMessage('OTP must be 6 digits'),
];

router.post('/register', registerValidation, register);
router.post('/login', loginValidation, login);
router.post('/verify-otp', otpValidation, verifyOTP);
router.post('/resend-otp', body('email').isEmail().normalizeEmail(), resendOTP);
router.post('/assign-voip', protect, assignVoIPNumber);
router.post('/forgot-password', body('email').isEmail().normalizeEmail(), forgotPassword);
router.post('/reset-password', [
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('code').isLength({ min: 6, max: 6 }).withMessage('Reset code must be 6 digits'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
], resetPassword);
router.post('/google', googleSignIn);
router.get('/google', googleOAuthRedirect);
router.get('/google/callback', googleOAuthCallback);
router.post('/apple', appleSignIn);

export default router;
