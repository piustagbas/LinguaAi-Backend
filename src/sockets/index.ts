import { Server as SocketServer } from 'socket.io';
import { Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import User from '../models/User';
import Message from '../models/Message';
import Transaction from '../models/Transaction';
import { translateText, calculateMessageCost } from '../services/translationService';
import { sendSms, getTwilioPhoneNumber, isFakeVirtualNumber, normalizePhone } from '../services/twilioService';

let io: SocketServer;

export function initializeSocket(httpServer: HttpServer): SocketServer {
  io = new SocketServer(httpServer, {
    cors: {
      origin: true,
      credentials: true,
    },
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token || socket.handshake.query?.token;

      if (!token) {
        return next(new Error('Authentication required'));
      }

      const secret = process.env.JWT_SECRET;
      if (!secret) {
        return next(new Error('JWT_SECRET not configured'));
      }

      const decoded = jwt.verify(token as string, secret) as { id: string };
      const user = await User.findById(decoded.id).select('-password');

      if (!user) {
        return next(new Error('User not found'));
      }

      (socket as any).user = user;
      next();
    } catch (error) {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    const user = (socket as any).user;
    console.log(`User connected: ${user.email} (${socket.id})`);

    const userNumbers = user.numbers || [];
    if (userNumbers.length > 0) {
      userNumbers.forEach((num: string) => {
        socket.join(`number:${num}`);
      });
    }
    socket.join(`user:${user._id}`);

    socket.on('send_message', async (data: {
      receiverNumber: string;
      message: string;
      sourceLanguage?: string;
      targetLanguage?: string;
    }) => {
      try {
        const { receiverNumber, message, sourceLanguage, targetLanguage } = data;

        if (!receiverNumber || !message) {
          socket.emit('error', { message: 'receiverNumber and message are required' });
          return;
        }

        let translatedMessage: string | undefined;

        if (sourceLanguage && targetLanguage && sourceLanguage !== targetLanguage) {
          try {
            translatedMessage = await translateText(message, sourceLanguage, targetLanguage);
          } catch (translationError) {
            console.error('Translation failed:', translationError);
          }
        }

        if (!user.isPremium) {
          const cost = calculateMessageCost();
          if (user.credits < cost) {
            socket.emit('error', { message: 'Insufficient credits' });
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

        let fromNumber = user.activeNumber || userNumbers[0];
        if (!fromNumber || isFakeVirtualNumber(fromNumber)) {
          fromNumber = getTwilioPhoneNumber();
          user.activeNumber = fromNumber;
          if (!user.numbers?.includes(fromNumber)) {
            user.numbers = [...(user.numbers || []), fromNumber];
          }
          await user.save();
        }
        fromNumber = normalizePhone(fromNumber);
        const toNumber = normalizePhone(receiverNumber);

        let twilioMessageSid: string | undefined;
        try {
          twilioMessageSid = await sendSms(toNumber, translatedMessage || message, fromNumber);
        } catch (smsErr: any) {
          socket.emit('error', { message: smsErr.message || 'Twilio SMS failed' });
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

        const populatedMessage = await Message.findById(newMessage._id).populate('senderId', 'name email');

        socket.emit('message_sent', {
          status: 'sent',
          message: populatedMessage,
        });

        io.to(`number:${toNumber}`).emit('receive_message', {
          from: fromNumber,
          fromName: user.name,
          message: populatedMessage,
        });
      } catch (error: any) {
        console.error('send_message error:', error);
        socket.emit('error', { message: error.message || 'Failed to send message' });
      }
    });

    socket.on('typing', (data: { receiverNumber: string }) => {
      if (data.receiverNumber) {
        io.to(`number:${data.receiverNumber}`).emit('typing', {
          from: user.activeNumber || userNumbers[0],
          fromName: user.name,
        });
      }
    });

    socket.on('stop_typing', (data: { receiverNumber: string }) => {
      if (data.receiverNumber) {
        io.to(`number:${data.receiverNumber}`).emit('stop_typing', {
          from: user.activeNumber || userNumbers[0],
        });
      }
    });

    socket.on('mark_read', async (data: { senderNumber: string }) => {
      if (data.senderNumber) {
        await Message.updateMany(
          {
            receiverNumber: { $in: userNumbers },
            senderId: data.senderNumber,
            read: { $ne: true },
          },
          { read: true },
        );
        io.to(`number:${data.senderNumber}`).emit('messages_read', {
          by: user.activeNumber || userNumbers[0],
          timestamp: new Date(),
        });
      }
    });

    socket.on('disconnect', () => {
      console.log(`User disconnected: ${user.email} (${socket.id})`);
    });
  });

  console.log('Socket.IO initialized');
  return io;
}

export function getIO(): SocketServer {
  if (!io) {
    throw new Error('Socket.IO not initialized. Call initializeSocket first.');
  }
  return io;
}
