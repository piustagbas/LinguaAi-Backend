import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { searchAvailableNumbers, purchaseNumber, releaseNumber } from '../services/twilioService';

const MAX_NUMBERS_FREE = 1;
const MAX_NUMBERS_PREMIUM = 3;

export const getAvailableNumbers = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const country = (req.query.country as string) || 'US';
    const numbers = await searchAvailableNumbers(country);
    res.status(200).json({ status: 'success', data: { numbers } });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const addNumber = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const { phoneNumber } = req.body;

    if (!phoneNumber) {
      res.status(400).json({ status: 'error', message: 'Phone number is required' });
      return;
    }

    const maxNumbers = user.isPremium ? MAX_NUMBERS_PREMIUM : MAX_NUMBERS_FREE;
    if (user.numbers.length >= maxNumbers) {
      res.status(403).json({
        status: 'error',
        message: user.isPremium
          ? 'Maximum of 3 numbers reached'
          : 'Free users can only have 1 number. Upgrade to premium for up to 3 numbers.',
      });
      return;
    }

    const purchased = await purchaseNumber(phoneNumber);
    user.numbers.push(purchased.phoneNumber);
    if (!user.activeNumber) {
      user.activeNumber = purchased.phoneNumber;
    }
    await user.save();

    res.status(200).json({
      status: 'success',
      message: 'Number added successfully',
      data: { numbers: user.numbers, activeNumber: user.activeNumber },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const switchNumber = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const { phoneNumber } = req.body;

    if (!phoneNumber) {
      res.status(400).json({ status: 'error', message: 'Phone number is required' });
      return;
    }

    if (!user.numbers.includes(phoneNumber)) {
      res.status(400).json({ status: 'error', message: 'Number not assigned to you' });
      return;
    }

    user.activeNumber = phoneNumber;
    await user.save();

    res.status(200).json({
      status: 'success',
      message: 'Active number switched',
      data: { activeNumber: user.activeNumber },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const removeNumber = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const { phoneNumber } = req.body;
    const index = user.numbers.indexOf(phoneNumber);

    if (index === -1) {
      res.status(400).json({ status: 'error', message: 'Number not assigned to you' });
      return;
    }

    if (user.numbers.length <= 1) {
      res.status(400).json({ status: 'error', message: 'Cannot remove your last number' });
      return;
    }

    user.numbers.splice(index, 1);
    if (user.activeNumber === phoneNumber) {
      user.activeNumber = user.numbers[0];
    }
    await user.save();

    res.status(200).json({
      status: 'success',
      message: 'Number removed',
      data: { numbers: user.numbers, activeNumber: user.activeNumber },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const getMyNumbers = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    res.status(200).json({
      status: 'success',
      data: { numbers: user.numbers, activeNumber: user.activeNumber },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};
