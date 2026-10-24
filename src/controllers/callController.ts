import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import Call from '../models/Call';
import Message from '../models/Message';
import User from '../models/User';
import Transaction from '../models/Transaction';
import {
  initiateCall,
  endCall,
  answerCall,
  speak,
  decodeClientState,
  getDefaultPhoneNumber,
  isOwnedNumber,
  normalizePhone,
  verifyWebhook,
} from '../services/telnyxService';
import { calculateCallCostPerMinute } from '../services/translationService';
import { getIO } from '../sockets';

interface CallClientState {
  callId?: string;
  sourceLang?: string;
  targetLang?: string;
  inbound?: boolean;
}

async function resolveCallerNumber(user: any): Promise<string> {
  const fallback = getDefaultPhoneNumber();
  let caller = user.activeNumber || user.numbers?.[0];

  if (!(await isOwnedNumber(caller))) {
    caller = fallback;
    const kept = [];
    for (const n of user.numbers || []) if (await isOwnedNumber(n)) kept.push(n);
    user.numbers = Array.from(new Set([...kept, fallback]));
    user.activeNumber = fallback;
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

    try {
      callRecord.providerCallId = await initiateCall(callerNumber, toNumber, {
        callId: String(callRecord._id),
        sourceLang: sourceLanguage,
        targetLang: targetLanguage,
      });
      callRecord.status = 'ringing';
      await callRecord.save();
    } catch (providerError: any) {
      callRecord.status = 'failed';
      await callRecord.save();
      res.status(502).json({
        status: 'error',
        message: providerError.message || 'Telnyx failed to place the call.',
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

    if (call.providerCallId) {
      await endCall(call.providerCallId);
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

/* ----------------------------- Telnyx webhooks ----------------------------- */

async function rejectUnverified(req: Request, res: Response): Promise<boolean> {
  if (await verifyWebhook((req as any).rawBody, req.headers as Record<string, any>)) return false;
  res.status(401).json({ status: 'error', message: 'Invalid Telnyx signature' });
  return true;
}

/** Call Control events for outbound and inbound calls. */
export const telnyxVoiceWebhook = async (req: Request, res: Response): Promise<void> => {
  if (await rejectUnverified(req, res)) return;
  // Acknowledge first; Telnyx retries webhooks that take too long.
  res.status(200).json({ received: true });

  try {
    const eventType: string | undefined = req.body?.data?.event_type;
    const payload = req.body?.data?.payload ?? {};
    const callControlId: string | undefined = payload.call_control_id;
    const state = decodeClientState<CallClientState>(payload.client_state) ?? {};
    if (!eventType || !callControlId) return;

    if (eventType === 'call.initiated' && payload.direction === 'incoming') {
      await answerCall(callControlId, { inbound: true });
      return;
    }

    const call = state.callId ? await Call.findById(state.callId) : await Call.findOne({ providerCallId: callControlId });

    switch (eventType) {
      case 'call.answered': {
        const lang = state.targetLang || state.sourceLang || 'en';
        if (call && call.status !== 'completed') {
          call.status = 'in-progress';
          if (!call.startedAt) call.startedAt = new Date();
          await call.save();
        }
        await speak(
          callControlId,
          state.inbound ? 'Hello from Lingua Call. Please try again later.' : 'Connected via Lingua Call.',
          lang,
        );
        break;
      }
      case 'call.hangup': {
        if (!call || call.status === 'completed') break;
        if (call.startedAt) {
          call.status = 'completed';
          call.endedAt = new Date();
          call.duration = Math.round((call.endedAt.getTime() - call.startedAt.getTime()) / 1000);
          call.cost = Math.ceil(call.duration / 60) * calculateCallCostPerMinute();
        } else {
          // Busy, rejected, no answer, or cancelled before pickup.
          call.status = 'failed';
        }
        await call.save();
        break;
      }
    }
  } catch (error: any) {
    console.error('Telnyx voice webhook error:', error.message);
  }
};

/** Inbound SMS from Telnyx → store message for the user who owns the To number */
export const telnyxSmsWebhook = async (req: Request, res: Response): Promise<void> => {
  if (await rejectUnverified(req, res)) return;
  res.status(200).json({ received: true });

  try {
    if (req.body?.data?.event_type !== 'message.received') return;

    const payload = req.body.data.payload ?? {};
    const from = normalizePhone(payload.from?.phone_number || '');
    const to = normalizePhone(payload.to?.[0]?.phone_number || '');
    const body = String(payload.text || '').trim();
    if (!from || !to || !body) return;

    const defaultNumber = process.env.TELNYX_PHONE_NUMBER?.trim();
    const owner = await User.findOne({
      $or: [
        { activeNumber: to },
        { numbers: to },
        ...(defaultNumber && normalizePhone(defaultNumber) === to
          ? [{ activeNumber: defaultNumber }, { numbers: defaultNumber }]
          : []),
      ],
    });

    await Message.create({
      senderId: undefined,
      senderNumber: from,
      receiverNumber: to,
      message: body,
      direction: 'inbound',
      messageType: 'text',
      providerMessageId: payload.id,
    });

    if (owner) {
      try {
        const io = getIO();
        const socketPayload = {
          senderNumber: from,
          receiverNumber: to,
          message: body,
          messageType: 'text',
          direction: 'inbound',
          timestamp: new Date().toISOString(),
        };
        io.to(`user:${owner._id}`).emit('receive_message', socketPayload);
        io.to(`number:${to}`).emit('receive_message', socketPayload);
      } catch (e) {
        console.warn('Could not emit inbound SMS socket event');
      }
    }
  } catch (error: any) {
    console.error('Telnyx SMS webhook error:', error.message);
  }
};
