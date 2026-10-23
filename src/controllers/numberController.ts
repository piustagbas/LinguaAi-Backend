import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import {
  searchAvailableNumbers,
  purchaseNumber,
  getTwilioPhoneNumber,
  isFakeVirtualNumber,
  normalizePhone,
} from '../services/twilioService';

const MAX_NUMBERS_FREE = 1;
const MAX_NUMBERS_PREMIUM = 3;

async function migrateFakeNumbers(user: any): Promise<void> {
  const trial = getTwilioPhoneNumber();
  const cleaned = (user.numbers || []).filter((n: string) => !isFakeVirtualNumber(n));
  const hadFake = (user.numbers || []).some((n: string) => isFakeVirtualNumber(n));
  const missingTrial = !cleaned.map(normalizePhone).includes(normalizePhone(trial));

  if (hadFake || cleaned.length === 0 || (missingTrial && cleaned.length === 0)) {
    user.numbers = cleaned.length ? cleaned : [trial];
    if (!user.numbers.includes(trial) && cleaned.length === 0) {
      user.numbers = [trial];
    }
    if (!user.activeNumber || isFakeVirtualNumber(user.activeNumber)) {
      user.activeNumber = user.numbers[0] || trial;
    }
    await user.save();
  } else if (!user.activeNumber || isFakeVirtualNumber(user.activeNumber)) {
    user.activeNumber = cleaned[0] || trial;
    if (!user.numbers?.length) user.numbers = [trial];
    await user.save();
  }
}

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

    await migrateFakeNumbers(user);

    const maxNumbers = user.isPremium ? MAX_NUMBERS_PREMIUM : MAX_NUMBERS_FREE;
    const normalized = normalizePhone(phoneNumber);

    if (user.numbers.map(normalizePhone).includes(normalized)) {
      user.activeNumber = normalized;
      await user.save();
      res.status(200).json({
        status: 'success',
        message: 'Number already assigned',
        data: { numbers: user.numbers, activeNumber: user.activeNumber },
      });
      return;
    }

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
    const assigned = normalizePhone(purchased.phoneNumber);
    user.numbers.push(assigned);
    if (!user.activeNumber || isFakeVirtualNumber(user.activeNumber)) {
      user.activeNumber = assigned;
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

    const normalized = normalizePhone(phoneNumber);
    if (!user.numbers.map(normalizePhone).includes(normalized)) {
      res.status(400).json({ status: 'error', message: 'Number not assigned to you' });
      return;
    }

    user.activeNumber = normalized;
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
    const normalized = normalizePhone(phoneNumber);
    const index = user.numbers.findIndex((n) => normalizePhone(n) === normalized);

    if (index === -1) {
      res.status(400).json({ status: 'error', message: 'Number not assigned to you' });
      return;
    }

    if (user.numbers.length <= 1) {
      res.status(400).json({ status: 'error', message: 'Cannot remove your last number' });
      return;
    }

    user.numbers.splice(index, 1);
    if (normalizePhone(user.activeNumber || '') === normalized) {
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
    await migrateFakeNumbers(user);

    // Ensure trial number is available for testing if user has none
    if (!user.numbers?.length) {
      const trial = getTwilioPhoneNumber();
      user.numbers = [trial];
      user.activeNumber = trial;
      await user.save();
    }

    res.status(200).json({
      status: 'success',
      data: { numbers: user.numbers, activeNumber: user.activeNumber },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};
