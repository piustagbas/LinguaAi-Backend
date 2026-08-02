import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import Call from '../models/Call';
import Transaction from '../models/Transaction';
import { initiateCall, endCall, generateTwimlVoiceResponse, generateTwimlStream, generateTwimlGatherInput } from '../services/twilioService';
import { translateText, calculateCallCostPerMinute } from '../services/translationService';

export const initiateNewCall = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = req.user!;
    const { receiverNumber, sourceLanguage, targetLanguage } = req.body;

    if (!receiverNumber || !sourceLanguage || !targetLanguage) {
      res.status(400).json({ status: 'error', message: 'receiverNumber, sourceLanguage, targetLanguage are required' });
      return;
    }

    const callerNumber = user.activeNumber || user.numbers[0];
    if (!callerNumber) {
      res.status(400).json({ status: 'error', message: 'No active number. Please add a number first.' });
      return;
    }

    const callRecord = await Call.create({
      userId: user._id,
      callerNumber,
      receiverNumber,
      sourceLanguage,
      targetLanguage,
      status: 'initiated',
    });

    const callbackUrl = `${process.env.SERVER_URL}/api/calls/twilio-voice?callId=${callRecord._id}&sourceLang=${sourceLanguage}&targetLang=${targetLanguage}`;
    const twilioSid = await initiateCall(callerNumber, receiverNumber, callbackUrl);

    if (twilioSid) {
      callRecord.twilioCallSid = twilioSid;
      callRecord.status = 'ringing';
      await callRecord.save();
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

    const wssUrl = `${process.env.WSS_URL || 'wss://localhost'}/media-stream?callId=${callId}&sourceLang=${sourceLang}&targetLang=${targetLang}`;
    const twiml = generateTwimlStream(targetLang as string || 'en', wssUrl);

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
        break;
      case 'in-progress':
        call.status = 'in-progress';
        call.startedAt = new Date();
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
