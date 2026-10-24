import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import {
  searchAvailableNumbers,
  purchaseNumber,
  getDefaultPhoneNumber,
  isOwnedNumber,
  isTelnyxConfigured,
  normalizePhone,
} from '../services/telnyxService';

const MAX_NUMBERS_FREE = 1;
const MAX_NUMBERS_PREMIUM = 3;

/**
 * Drops fake signup numbers and numbers not on the Telnyx account (e.g. left
 * over from Twilio), falling back to the default Telnyx number.
 */
async function migrateStaleNumbers(user: any): Promise<void> {
  if (!isTelnyxConfigured()) return;
  const fallback = getDefaultPhoneNumber();
  const original: string[] = user.numbers || [];
  const kept: string[] = [];
  for (const n of original) if (await isOwnedNumber(n)) kept.push(normalizePhone(n));

  const numbers = kept.length ? Array.from(new Set(kept)) : [fallback];
  const active = user.activeNumber && numbers.includes(normalizePhone(user.activeNumber))
    ? normalizePhone(user.activeNumber)
    : numbers[0];

  if (numbers.join() !== original.join() || active !== user.activeNumber) {
    user.numbers = numbers;
    user.activeNumber = active;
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

    await migrateStaleNumbers(user);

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

    const defaultNumber = normalizePhone(getDefaultPhoneNumber());
    const ownNumbers = user.numbers.filter((n) => normalizePhone(n) !== defaultNumber);
    if (ownNumbers.length >= maxNumbers) {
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
    // The shared default number is only a placeholder, so a picked number replaces it.
    user.numbers = [...ownNumbers, assigned];
    user.activeNumber = assigned;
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
    await migrateStaleNumbers(user);

    res.status(200).json({
      status: 'success',
      data: { numbers: user.numbers, activeNumber: user.activeNumber },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};
