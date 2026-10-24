import express, { NextFunction, Request, Response } from 'express';
import { TRIAL_CREDITS, isSimulationMode } from './config';
import { COUNTRIES, isCountryCode } from './inventory';
import { TRIAL_EXHAUSTED, canUseRealNetwork, reserveCredit } from './credits';
import { TelnyxSendError, placeCall, sendSms } from './telnyxService';
import * as db from './db';
import { ActivityKind, BurnerUser, VirtualLine } from './types';

/**
 * Burner Line API, mounted at /api/burner.
 *
 *   GET  /user/profile          active line, country, trial credits
 *   GET  /numbers/available     mock inventory for US / CA / UK
 *   POST /user/select-number    { numberId } or { country }
 *   POST /send-sms              { to, text }   costs 1 trial credit
 *   POST /call                  { to }         costs 1 trial credit
 *   POST /user/upgrade          mock premium upgrade (no payment)
 *   GET  /chat/contacts         other app users (free chat)
 *   GET  /chat/:peerId          app-to-app conversation
 *   POST /chat/send             { toUserId, text }  always free
 *   POST /dev/reset             reseed the mock DB
 *
 * Auth is mocked: the caller is identified by the `X-Burner-User-Id` header
 * (defaults to `demo-user`). Replace `identifyUser` with your JWT `protect`
 * middleware when moving to real accounts.
 */

interface BurnerRequest extends Request {
  burnerUser?: BurnerUser;
}

const E164 = /^\+[1-9]\d{7,14}$/;
const MAX_SMS_LENGTH = 1600;
const isProduction = process.env.NODE_ENV === 'production';

const router = express.Router();

/* ---------------------------- Helpers ---------------------------- */

function identifyUser(req: BurnerRequest, _res: Response, next: NextFunction): void {
  const raw = req.header('X-Burner-User-Id') || 'demo-user';
  const id = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'demo-user';
  req.burnerUser = db.getOrCreateUser(id);
  next();
}

const currentUser = (req: BurnerRequest): BurnerUser => req.burnerUser as BurnerUser;

function serializeLine(line: VirtualLine | null, viewerId?: string) {
  if (!line) return null;
  const country = COUNTRIES[line.country];
  return {
    id: line.id,
    country: line.country,
    countryName: country.name,
    flag: country.flag,
    phoneNumber: line.phoneNumber,
    city: line.city,
    isReal: Boolean(line.isReal),
    available: line.assignedTo === null || line.assignedTo === viewerId,
    isMine: line.assignedTo === viewerId,
  };
}

function buildProfile(user: BurnerUser) {
  return {
    user: { id: user.id, name: user.name },
    activeLine: serializeLine(db.getLine(user.activeLineId), user.id),
    credits: {
      remaining: user.trialCredits,
      total: TRIAL_CREDITS,
      isPremium: user.isPremium,
      exhausted: !canUseRealNetwork(user),
    },
    mode: isSimulationMode() ? 'simulation' : 'live',
    recentActivity: db.getActivity(user.id, 10),
  };
}

function trialExhaustedResponse(res: Response, user: BurnerUser): void {
  res.status(402).json({
    status: 'error',
    code: TRIAL_EXHAUSTED,
    message: 'Your free trial credits are used up. Upgrade to Premium to keep calling and texting real phones. App-to-app chat is still free.',
    upgradeRequired: true,
    profile: buildProfile(user),
  });
}

/**
 * Shared flow for SMS and calls: validate, enforce the trial, reserve a
 * credit, hit Telnyx, and refund if Telnyx fails.
 */
async function handleRealNetworkAction(
  req: BurnerRequest,
  res: Response,
  kind: ActivityKind,
  send: (from: string, to: string) => Promise<{ providerId: string; simulated: boolean }>,
  text?: string,
): Promise<void> {
  const user = currentUser(req);
  const to = String(req.body?.to ?? '').replace(/[\s()-]/g, '');

  if (!E164.test(to)) {
    res.status(400).json({ status: 'error', code: 'INVALID_NUMBER', message: 'Enter the destination in international format, e.g. +14155550123.' });
    return;
  }

  const line = db.getLine(user.activeLineId);
  if (!line) {
    res.status(409).json({ status: 'error', code: 'NO_ACTIVE_LINE', message: 'Pick a virtual number first.' });
    return;
  }

  if (!canUseRealNetwork(user)) {
    trialExhaustedResponse(res, user);
    return;
  }

  const refund = reserveCredit(user);
  const base = { id: db.newId(), userId: user.id, kind, from: line.phoneNumber, to, text, createdAt: new Date().toISOString() };

  try {
    const result = await send(line.phoneNumber, to);
    db.logActivity({ ...base, status: 'sent', simulated: result.simulated, providerId: result.providerId });
    res.json({ status: 'success', simulated: result.simulated, providerId: result.providerId, profile: buildProfile(user) });
  } catch (err) {
    refund();
    db.logActivity({ ...base, status: 'failed', simulated: isSimulationMode() });
    const status = err instanceof TelnyxSendError ? err.status : 502;
    res.status(status).json({ status: 'error', code: 'PROVIDER_ERROR', message: (err as Error).message, profile: buildProfile(user) });
  }
}

/* ---------------------------- Routes ----------------------------- */

router.use(identifyUser);

router.get('/user/profile', (req: BurnerRequest, res) => {
  res.json({ status: 'success', ...buildProfile(currentUser(req)) });
});

router.get('/numbers/available', (req: BurnerRequest, res) => {
  const userId = currentUser(req).id;
  const countries = Object.entries(COUNTRIES).map(([code, meta]) => ({
    code,
    ...meta,
    lines: db.getInventory().filter((l) => l.country === code).map((l) => serializeLine(l, userId)),
  }));
  res.json({ status: 'success', countries });
});

router.post('/user/select-number', (req: BurnerRequest, res) => {
  const user = currentUser(req);
  const { numberId, country } = req.body ?? {};

  let line: VirtualLine | null = null;
  if (numberId) {
    line = db.getLine(String(numberId));
    if (!line) {
      res.status(404).json({ status: 'error', code: 'NOT_FOUND', message: 'That number does not exist.' });
      return;
    }
    if (line.assignedTo && line.assignedTo !== user.id) {
      res.status(409).json({ status: 'error', code: 'LINE_TAKEN', message: 'That number is in use by another user.' });
      return;
    }
  } else if (isCountryCode(country)) {
    line = db.findFreeLine(country, user.id);
    if (!line) {
      res.status(409).json({ status: 'error', code: 'SOLD_OUT', message: `No free ${COUNTRIES[country].name} lines right now.` });
      return;
    }
  } else {
    res.status(400).json({ status: 'error', code: 'BAD_REQUEST', message: 'Send either numberId or country (US, CA, UK).' });
    return;
  }

  db.assignLine(user, line);
  res.json({ status: 'success', ...buildProfile(user) });
});

router.post('/send-sms', async (req: BurnerRequest, res) => {
  const text = String(req.body?.text ?? '').trim();
  if (!text) {
    res.status(400).json({ status: 'error', code: 'EMPTY_MESSAGE', message: 'Message text is required.' });
    return;
  }
  if (text.length > MAX_SMS_LENGTH) {
    res.status(400).json({ status: 'error', code: 'MESSAGE_TOO_LONG', message: `Messages are limited to ${MAX_SMS_LENGTH} characters.` });
    return;
  }
  await handleRealNetworkAction(req, res, 'sms', (from, to) => sendSms(from, to, text), text);
});

router.post('/call', async (req: BurnerRequest, res) => {
  await handleRealNetworkAction(req, res, 'call', placeCall);
});

router.post('/user/upgrade', (req: BurnerRequest, res) => {
  if (isProduction) {
    res.status(403).json({ status: 'error', message: 'Wire this to /api/payments before enabling in production.' });
    return;
  }
  const user = currentUser(req);
  user.isPremium = true;
  db.saveUser(user);
  res.json({ status: 'success', message: 'Premium activated (mock, no payment taken).', ...buildProfile(user) });
});

/* -------------------- Free app-to-app messaging ------------------ */

router.get('/chat/contacts', (req: BurnerRequest, res) => {
  const me = currentUser(req).id;
  const contacts = db.listUsers().filter((u) => u.id !== me).map((u) => ({ id: u.id, name: u.name }));
  res.json({ status: 'success', contacts });
});

router.get('/chat/:peerId', (req: BurnerRequest, res) => {
  const peerId = String(req.params.peerId);
  res.json({ status: 'success', messages: db.getConversation(currentUser(req).id, peerId) });
});

router.post('/chat/send', (req: BurnerRequest, res) => {
  const me = currentUser(req);
  const toUserId = String(req.body?.toUserId ?? '');
  const text = String(req.body?.text ?? '').trim();

  if (!text || !db.listUsers().some((u) => u.id === toUserId) || toUserId === me.id) {
    res.status(400).json({ status: 'error', code: 'BAD_REQUEST', message: 'A valid recipient and message are required.' });
    return;
  }

  const message = { id: db.newId(), fromUserId: me.id, toUserId, text: text.slice(0, 4000), createdAt: new Date().toISOString() };
  db.addAppMessage(message);
  res.json({ status: 'success', message, messages: db.getConversation(me.id, toUserId) });
});

/* ------------------------------ Dev ------------------------------ */

router.post('/dev/reset', (req: BurnerRequest, res) => {
  if (isProduction) {
    res.status(403).json({ status: 'error', message: 'Reset is disabled in production.' });
    return;
  }
  db.resetDb();
  req.burnerUser = db.getOrCreateUser(currentUser(req).id);
  res.json({ status: 'success', ...buildProfile(currentUser(req)) });
});

export default router;
