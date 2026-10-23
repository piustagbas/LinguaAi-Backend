import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import Message from '../models/Message';
import User from '../models/User';
import Transaction from '../models/Transaction';
import { translateText, calculateMessageCost } from '../services/translationService';
import {
  sendSms,
  getTwilioPhoneNumber,
  isFakeVirtualNumber,
  normalizePhone,
} from '../services/twilioService';

async function resolveSenderNumber(user: any): Promise<string> {
  const trial = getTwilioPhoneNumber();
  let from = user.activeNumber || user.numbers?.[0];

  if (!from || isFakeVirtualNumber(from)) {
    from = trial;
    user.numbers = Array.from(new Set([...(user.numbers || []).filter((n: string) => !isFakeVirtualNumber(n)), trial]));
    user.activeNumber = trial;
    await user.save();
  }

  return normalizePhone(from);
}

export const getChats = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const userNumbers = (user.numbers || []).map(normalizePhone);
    if (user.activeNumber) userNumbers.push(normalizePhone(user.activeNumber));
    const uniqueNumbers = Array.from(new Set(userNumbers.filter(Boolean)));

    const conversations = await Message.aggregate([
      {
        $match: {
          $or: [
            { senderId: user._id },
            { receiverNumber: { $in: uniqueNumbers } },
            { senderNumber: { $in: uniqueNumbers } },
          ],
        },
      },
      { $sort: { timestamp: -1 } },
      {
        $group: {
          _id: {
            $cond: [
              { $eq: ['$senderId', user._id] },
              '$receiverNumber',
              {
                $cond: [
                  { $in: ['$receiverNumber', uniqueNumbers] },
                  '$senderNumber',
                  '$receiverNumber',
                ],
              },
            ],
          },
          lastMessage: { $first: '$$ROOT' },
        },
      },
      { $sort: { 'lastMessage.timestamp': -1 } },
    ]);

    const chats = await Promise.all(
      conversations.map(async (conv) => {
        const otherNumber = conv._id || conv.lastMessage?.receiverNumber;
        if (!otherNumber) return null;
        const otherUser = await User.findOne({ numbers: otherNumber });
        return {
          id: String(otherNumber),
          otherNumber,
          otherName: otherUser?.name || otherNumber,
          lastMessage: conv.lastMessage.message,
          lastMessageTranslated: conv.lastMessage.translatedMessage,
          timestamp: conv.lastMessage.timestamp,
          unread: 0,
        };
      }),
    );

    res.status(200).json({ status: 'success', data: { chats: chats.filter(Boolean) } });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const getMessages = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const contactNumber = normalizePhone(decodeURIComponent(req.params.contactNumber));
    const user = req.user!;
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 50;
    const skip = (page - 1) * limit;

    const userNumbers = (user.numbers || []).map(normalizePhone);
    if (user.activeNumber) userNumbers.push(normalizePhone(user.activeNumber));

    const messages = await Message.find({
      $or: [
        { senderId: user._id, receiverNumber: contactNumber },
        { senderNumber: contactNumber, receiverNumber: { $in: userNumbers } },
        { receiverNumber: contactNumber, senderNumber: { $in: userNumbers } },
      ],
    })
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(limit)
      .populate('senderId', 'name');

    const total = await Message.countDocuments({
      $or: [
        { senderId: user._id, receiverNumber: contactNumber },
        { senderNumber: contactNumber, receiverNumber: { $in: userNumbers } },
        { receiverNumber: contactNumber, senderNumber: { $in: userNumbers } },
      ],
    });

    res.status(200).json({
      status: 'success',
      data: {
        messages: messages.reverse(),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const sendMessage = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const { receiverNumber, message, sourceLanguage, targetLanguage } = req.body;

    if (!receiverNumber || !message) {
      res.status(400).json({ status: 'error', message: 'receiverNumber and message are required' });
      return;
    }

    const toNumber = normalizePhone(receiverNumber);
    const fromNumber = await resolveSenderNumber(user);

    let translatedMessage: string | undefined;
    if (sourceLanguage && targetLanguage && sourceLanguage !== targetLanguage) {
      translatedMessage = await translateText(message, sourceLanguage, targetLanguage);
    }

    if (!user.isPremium) {
      const cost = calculateMessageCost();
      if (user.credits < cost) {
        res.status(403).json({ status: 'error', message: 'Insufficient credits' });
        return;
      }
      user.credits = Math.max(0, user.credits - cost);
      await Transaction.create({
        userId: user._id,
        type: 'message_deduction',
        amount: -cost,
        creditsBefore: user.credits + cost,
        creditsAfter: user.credits,
        description: `Message to ${toNumber}`,
      });
      await user.save();
    }

    // SMS body: send translated text when available so the recipient gets their language
    const smsBody = translatedMessage || message;
    let twilioMessageSid: string | undefined;
    try {
      twilioMessageSid = await sendSms(toNumber, smsBody, fromNumber);
    } catch (smsError: any) {
      res.status(502).json({
        status: 'error',
        message: smsError.message || 'Twilio SMS failed. On trial accounts, verify the destination number first.',
      });
      return;
    }

    const newMessage = await Message.create({
      senderId: user._id,
      senderNumber: fromNumber,
      receiverNumber: toNumber,
      message,
      translatedMessage,
      sourceLanguage,
      targetLanguage,
      direction: 'outbound',
      messageType: 'text',
      twilioMessageSid,
    });

    res.status(201).json({
      status: 'success',
      data: { message: newMessage },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};
