import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import Call from '../models/Call';
import Message from '../models/Message';
import User from '../models/User';
import Transaction from '../models/Transaction';
import {
  initiateCall,
  endCall,
  generateTwimlVoiceResponse,
  generateTwimlStream,
  getTwilioPhoneNumber,
  isFakeVirtualNumber,
  normalizePhone,
} from '../services/twilioService';
import { calculateCallCostPerMinute } from '../services/translationService';
import { getIO } from '../sockets';

async function resolveCallerNumber(user: any): Promise<string> {
  const trial = getTwilioPhoneNumber();
  let caller = user.activeNumber || user.numbers?.[0];

  if (!caller || isFakeVirtualNumber(caller)) {
    caller = trial;
    user.numbers = Array.from(new Set([...(user.numbers || []).filter((n: string) => !isFakeVirtualNumber(n)), trial]));
    user.activeNumber = trial;
    await user.save();
  }

  return normalizePhone(caller);
}

export const initiateNewCall = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const { receiverNumber, sourceLanguage, targetLanguage } = req.body;

    if (!receiverNumber || !sourceLanguage || !targetLanguage) {
      res.status(400).json({ status: 'error', message: 'receiverNumber, sourceLanguage, targetLanguage are required' });
      return;
    }

    const callerNumber = await resolveCallerNumber(user);
    const toNumber = normalizePhone(receiverNumber);

    const callRecord = await Call.create({
      userId: user._id,
      callerNumber,
      receiverNumber: toNumber,
      sourceLanguage,
      targetLanguage,
      status: 'initiated',
    });

    const callbackUrl =
      `${process.env.SERVER_URL}/api/call/twilio-voice` +
      `?callId=${callRecord._id}&sourceLang=${encodeURIComponent(sourceLanguage)}&targetLang=${encodeURIComponent(targetLanguage)}`;

    try {
      const twilioSid = await initiateCall(callerNumber, toNumber, callbackUrl);
      callRecord.twilioCallSid = twilioSid;
      callRecord.status = 'ringing';
      await callRecord.save();
    } catch (twilioError: any) {
      callRecord.status = 'failed';
      await callRecord.save();
      res.status(502).json({
        status: 'error',
        message: twilioError.message || 'Twilio failed to place the call. On trial accounts, verify the destination number in Twilio Console first.',
      });
      return;
    }

    res.status(200).json({
      status: 'success',
      data: { call: callRecord },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const getCallHistory = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    const calls = await Call.find({ userId: req.user!._id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Call.countDocuments({ userId: req.user!._id });

    res.status(200).json({
      status: 'success',
      data: {
        calls,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const endActiveCall = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { callId } = req.params;
    const call = await Call.findOne({ _id: callId, userId: req.user!._id });

    if (!call) {
      res.status(404).json({ status: 'error', message: 'Call not found' });
      return;
    }

    if (call.twilioCallSid) {
      await endCall(call.twilioCallSid);
    }

    call.status = 'completed';
    call.endedAt = new Date();
    if (call.startedAt) {
      call.duration = Math.round((call.endedAt.getTime() - call.startedAt.getTime()) / 1000);
    }
    call.cost = Math.ceil(call.duration / 60) * calculateCallCostPerMinute();
    await call.save();

    const user = req.user!;
    if (!user.isPremium) {
      const costToDeduct = call.cost;
      user.credits = Math.max(0, user.credits - costToDeduct);
      await Transaction.create({
        userId: user._id,
        type: 'call_deduction',
        amount: -costToDeduct,
        creditsBefore: user.credits + costToDeduct,
        creditsAfter: user.credits,
        description: `Call to ${call.receiverNumber} (${call.duration}s)`,
      });
      await user.save();
    }

    res.status(200).json({ status: 'success', data: { call } });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message });
  }
};

export const twilioVoiceWebhook = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { callId, sourceLang, targetLang } = req.query;
    const lang = (targetLang as string) || (sourceLang as string) || 'en';

    const wssBase = process.env.WSS_URL;
    const wssUrl = wssBase && !wssBase.includes('localhost')
      ? `${wssBase.replace(/\/$/, '')}/media-stream?callId=${callId}&sourceLang=${sourceLang}&targetLang=${targetLang}`
      : undefined;

    const twiml = generateTwimlStream(lang, wssUrl);
    res.type('text/xml').send(twiml);
  } catch (error: any) {
    console.error('Twilio voice webhook error:', error);
    res.type('text/xml').send(generateTwimlVoiceResponse('An error occurred. Please try again.'));
  }
};

export const twilioStatusWebhook = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { CallSid, CallStatus } = req.body;

    const call = await Call.findOne({ twilioCallSid: CallSid });
    if (!call) {
      res.status(200).send('');
      return;
    }

    switch (CallStatus) {
      case 'ringing':
        call.status = 'ringing';
        break;
      case 'in-progress':
        call.status = 'in-progress';
        if (!call.startedAt) call.startedAt = new Date();
        break;
      case 'completed':
        call.status = 'completed';
        call.endedAt = new Date();
        if (call.startedAt) {
          call.duration = Math.round((call.endedAt.getTime() - call.startedAt.getTime()) / 1000);
        }
        call.cost = Math.ceil(call.duration / 60) * calculateCallCostPerMinute();
        break;
      case 'failed':
      case 'busy':
      case 'no-answer':
        call.status = 'failed';
        break;
    }

    await call.save();
    res.status(200).send('');
  } catch (error: any) {
    console.error('Status webhook error:', error);
    res.status(200).send('');
  }
};

/** Inbound SMS from Twilio → store message for the user who owns the To number */
export const twilioSmsWebhook = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const from = normalizePhone(req.body.From || '');
    const to = normalizePhone(req.body.To || '');
    const body = (req.body.Body || '').trim();
    const sid = req.body.MessageSid;

    if (!from || !to || !body) {
      res.type('text/xml').send('<Response></Response>');
      return;
    }

    const owner = await User.findOne({
      $or: [
        { activeNumber: to },
        { numbers: to },
        { activeNumber: getTwilioPhoneNumber() },
        { numbers: getTwilioPhoneNumber() },
      ],
    });

    await Message.create({
      senderId: undefined,
      senderNumber: from,
      receiverNumber: to,
      message: body,
      direction: 'inbound',
      messageType: 'text',
      twilioMessageSid: sid,
    });

    if (owner) {
      try {
        const io = getIO();
        const payload = {
          senderNumber: from,
          receiverNumber: to,
          message: body,
          messageType: 'text',
          direction: 'inbound',
          timestamp: new Date().toISOString(),
        };
        io.to(`user:${owner._id}`).emit('receive_message', payload);
        io.to(`number:${to}`).emit('receive_message', payload);
      } catch (e) {
        console.warn('Could not emit inbound SMS socket event');
      }
    }

    res.type('text/xml').send('<Response></Response>');
  } catch (error: any) {
    console.error('Twilio SMS webhook error:', error);
    res.type('text/xml').send('<Response></Response>');
  }
};
