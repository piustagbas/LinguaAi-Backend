import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';

// @desc    Get user profile
// @route   GET /api/users/profile
// @access  Private
export const getProfile = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;

    res.status(200).json({
      status: 'success',
      data: {
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          credits: user.credits,
          preferredLanguages: user.preferredLanguages,
          numbers: user.numbers,
          activeNumber: user.activeNumber,
          trialActive: user.trialActive,
          trialStartDate: user.trialStartDate,
          isPremium: user.isPremium,
          isAdmin: !!(user as any).isAdmin,
          policiesAccepted: !!(user as any).policiesAccepted,
          policyVersionAccepted: (user as any).policyVersionAccepted,
          createdAt: user.createdAt,
        },
      },
    });
  } catch (error: any) {
    console.error('Get profile error:', error);
    res.status(500).json({
      status: 'error',
      message: error.message || 'Internal server error',
    });
  }
};

// @desc    Update user profile
// @route   PUT /api/users/profile
// @access  Private
export const updateProfile = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const { name, preferredLanguages } = req.body;

    // Update fields
    if (name) user.name = name;
    if (preferredLanguages) user.preferredLanguages = preferredLanguages;

    await user.save();

    res.status(200).json({
      status: 'success',
      message: 'Profile updated successfully',
      data: {
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          credits: user.credits,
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
  } catch (error: any) {
    console.error('Update profile error:', error);
    res.status(500).json({
      status: 'error',
      message: error.message || 'Internal server error',
    });
  }
};






