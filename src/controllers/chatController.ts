import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import Message from '../models/Message';
import User from '../models/User';
import Transaction from '../models/Transaction';
import { translateText, calculateMessageCost } from '../services/translationService';

export const getChats = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const userNumbers = user.numbers;

    const conversations = await Message.aggregate([
      {
        $match: {
          $or: [
            { senderId: user._id },
            { receiverNumber: { $in: userNumbers } },
          ],
        },
      },
      {
        $sort: { timestamp: -1 },
      },
      {
        $group: {
          _id: {
            $cond: [
              { $eq: ['$senderId', user._id] },
              '$receiverNumber',
              '$senderId',
            ],
          },
          lastMessage: { $first: '$$ROOT' },
        },
      },
      { $sort: { 'lastMessage.timestamp': -1 } },
    ]);

    const chats = await Promise.all(
      conversations.map(async (conv) => {
        const otherNumber = conv._id;
        const otherUser = await User.findOne({ numbers: otherNumber });
        return {
          id: conv.lastMessage._id,
          otherNumber,
          otherName: otherUser?.name || otherNumber,
          lastMessage: conv.lastMessage.message,
          lastMessageTranslated: conv.lastMessage.translatedMessage,
          timestamp: conv.lastMessage.timestamp,
          unread: 0,
        };
      }),
    );

    res.status(200).json({ status: 'success', data: { chats } });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const getMessages = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { contactNumber } = req.params;
    const user = req.user!;
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 50;
    const skip = (page - 1) * limit;

    const messages = await Message.find({
      $or: [
        { senderId: user._id, receiverNumber: contactNumber },
        { receiverNumber: { $in: user.numbers }, senderId: contactNumber },
      ],
    })
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(limit)
      .populate('senderId', 'name');

    const total = await Message.countDocuments({
      $or: [
        { senderId: user._id, receiverNumber: contactNumber },
        { receiverNumber: { $in: user.numbers } },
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
        description: `Message to ${receiverNumber}`,
      });
      await user.save();
    }

    const newMessage = await Message.create({
      senderId: user._id,
      receiverNumber,
      message,
      translatedMessage,
      sourceLanguage,
      targetLanguage,
    });

    res.status(201).json({
      status: 'success',
      data: { message: newMessage },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};
