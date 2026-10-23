import twilio from 'twilio';
import type { Twilio } from 'twilio';

export interface TwilioNumber {
  phoneNumber: string;
  friendlyName: string;
  sid: string;
}

function getAccountSid() {
  return process.env.TWILIO_ACCOUNT_SID?.trim();
}

function getAuthToken() {
  return process.env.TWILIO_AUTH_TOKEN?.trim();
}

function getConfiguredPhone() {
  return process.env.TWILIO_PHONE_NUMBER?.trim();
}

let cachedClient: Twilio | null | undefined;

function getClient(): Twilio | null {
  if (cachedClient !== undefined) return cachedClient;
  const accountSid = getAccountSid();
  const authToken = getAuthToken();
  cachedClient = accountSid && authToken ? twilio(accountSid, authToken) : null;
  return cachedClient;
}

function requireClient() {
  const client = getClient();
  if (!client) {
    throw new Error('Twilio is not configured. Set TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN in .env');
  }
  return client;
}

function apiBaseUrl(): string {
  const base = process.env.SERVER_URL;
  if (!base) {
    throw new Error('SERVER_URL is required for Twilio webhooks');
  }
  return base.replace(/\/$/, '');
}

/** E.164 trial/trunk number used as From for calls and SMS */
export function getTwilioPhoneNumber(): string {
  const twilioPhoneNumber = getConfiguredPhone();
  if (!twilioPhoneNumber) {
    throw new Error('TWILIO_PHONE_NUMBER is not set in .env');
  }
  return twilioPhoneNumber;
}

export function isTwilioConfigured(): boolean {
  return !!(getAccountSid() && getAuthToken() && getConfiguredPhone());
}

export function normalizePhone(phone: string): string {
  return phone.replace(/[\s()-]/g, '');
}

/** True for old fake signup numbers like "+1 (213) 555-1234" */
export function isFakeVirtualNumber(phone?: string): boolean {
  if (!phone) return true;
  return /[()]/.test(phone) || phone.includes('555') || !phone.startsWith('+');
}

export async function searchAvailableNumbers(country: string = 'US'): Promise<TwilioNumber[]> {
  const twilioClient = requireClient();
  const configured = getTwilioPhoneNumber();

  // Prefer already-owned numbers (trial accounts typically have one).
  try {
    const owned = await twilioClient.incomingPhoneNumbers.list({ limit: 20 });
    if (owned.length > 0) {
      const filtered = owned.filter((n) =>
        country === 'US' ? n.phoneNumber.startsWith('+1') : true,
      );
      const list = (filtered.length ? filtered : owned).map((n) => ({
        phoneNumber: n.phoneNumber,
        friendlyName: n.friendlyName || n.phoneNumber,
        sid: n.sid,
      }));
      return list;
    }
  } catch (err: any) {
    console.warn('Could not list owned Twilio numbers:', err.message);
  }

  // Fall back to Twilio inventory search
  try {
    const availableNumbers = await twilioClient.availablePhoneNumbers(country).local.list({
      limit: 10,
      voiceEnabled: true,
      smsEnabled: true,
    });
    if (availableNumbers.length > 0) {
      return availableNumbers.map((num: any) => ({
        phoneNumber: num.phoneNumber,
        friendlyName: num.friendlyName,
        sid: num.sid || num.phoneNumber,
      }));
    }
  } catch (err: any) {
    console.warn('Available number search failed:', err.message);
  }

  // Last resort: show configured env number so the user can assign it after claiming in Console
  return [{
    phoneNumber: configured,
    friendlyName: `${configured} (claim in Twilio Console if missing)`,
    sid: 'trial_configured',
  }];
}

export async function purchaseNumber(phoneNumber: string): Promise<TwilioNumber> {
  const twilioClient = requireClient();
  const normalized = normalizePhone(phoneNumber);
  const trialNumber = normalizePhone(getTwilioPhoneNumber());

  // Already-owned trial number: assign without buying again
  if (normalized === trialNumber) {
    const owned = await twilioClient.incomingPhoneNumbers.list({ phoneNumber: trialNumber, limit: 1 });
    if (owned.length > 0) {
      await configureNumberWebhooks(owned[0].sid);
      return {
        phoneNumber: owned[0].phoneNumber,
        friendlyName: owned[0].friendlyName || owned[0].phoneNumber,
        sid: owned[0].sid,
      };
    }
    return {
      phoneNumber: getTwilioPhoneNumber(),
      friendlyName: getTwilioPhoneNumber(),
      sid: 'trial_configured',
    };
  }

  const purchased = await twilioClient.incomingPhoneNumbers.create({
    phoneNumber: normalized,
    voiceUrl: `${apiBaseUrl()}/api/call/twilio-voice`,
    smsUrl: `${apiBaseUrl()}/api/call/twilio-sms`,
    statusCallback: `${apiBaseUrl()}/api/call/twilio-status`,
  });

  return {
    phoneNumber: purchased.phoneNumber,
    friendlyName: purchased.friendlyName,
    sid: purchased.sid,
  };
}

export async function releaseNumber(numberSid: string): Promise<void> {
  if (!numberSid || numberSid.startsWith('mock_') || numberSid === 'trial_configured') {
    return;
  }
  const twilioClient = requireClient();
  await twilioClient.incomingPhoneNumbers(numberSid).remove();
}

export async function configureNumberWebhooks(numberSid?: string): Promise<void> {
  if (!isTwilioConfigured()) return;

  try {
    const twilioClient = requireClient();
    const base = apiBaseUrl();
    const voiceUrl = `${base}/api/call/twilio-voice`;
    const smsUrl = `${base}/api/call/twilio-sms`;
    const statusCallback = `${base}/api/call/twilio-status`;

    let sid = numberSid;
    if (!sid) {
      const owned = await twilioClient.incomingPhoneNumbers.list({
        phoneNumber: getTwilioPhoneNumber(),
        limit: 1,
      });
      if (!owned.length) {
        console.warn('Twilio number not found on account; skip webhook config');
        return;
      }
      sid = owned[0].sid;
    }

    await twilioClient.incomingPhoneNumbers(sid).update({
      voiceUrl,
      smsUrl,
      statusCallback,
      voiceMethod: 'POST',
      smsMethod: 'POST',
    });
    console.log(`Twilio webhooks configured for ${sid}: voice=${voiceUrl} sms=${smsUrl}`);
  } catch (err: any) {
    console.error('Failed to configure Twilio webhooks:', err.message);
  }
}

export async function initiateCall(
  from: string,
  to: string,
  callbackUrl: string,
): Promise<string> {
  const twilioClient = requireClient();
  const fromNumber = normalizePhone(from) || getTwilioPhoneNumber();
  const toNumber = normalizePhone(to);

  const call = await twilioClient.calls.create({
    from: fromNumber,
    to: toNumber,
    url: callbackUrl,
    statusCallback: `${apiBaseUrl()}/api/call/twilio-status`,
    statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
    statusCallbackMethod: 'POST',
  });

  return call.sid;
}

export async function endCall(callSid: string): Promise<void> {
  if (!callSid || callSid.startsWith('CA_mock_')) {
    return;
  }
  const twilioClient = requireClient();
  await twilioClient.calls(callSid).update({ status: 'completed' });
}

export async function sendSms(to: string, body: string, from?: string): Promise<string> {
  const twilioClient = requireClient();
  const fromNumber = normalizePhone(from || getTwilioPhoneNumber());
  const toNumber = normalizePhone(to);

  const message = await twilioClient.messages.create({
    from: fromNumber,
    to: toNumber,
    body,
  });

  return message.sid;
}

export function generateTwimlVoiceResponse(
  sayText: string,
  language: string = 'en',
  nextAction?: string,
): string {
  const voice = language.startsWith('es') ? 'Polly.Lupe' :
    language.startsWith('fr') ? 'Polly.Celine' :
    language.startsWith('de') ? 'Polly.Marlene' :
    language.startsWith('it') ? 'Polly.Bianca' :
    language.startsWith('pt') ? 'Polly.Camila' :
    language.startsWith('ja') ? 'Polly.Mizuki' :
    language.startsWith('ko') ? 'Polly.Seoyeon' :
    language.startsWith('zh') ? 'Polly.Zhiyu' :
    language.startsWith('ar') ? 'Polly.Zeina' :
    language.startsWith('hi') ? 'Polly.Aditi' :
    language.startsWith('ru') ? 'Polly.Tatyana' :
    language.startsWith('nl') ? 'Polly.Lotte' :
    'Polly.Joanna';

  let twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${voice}" language="${language}">${escapeXml(sayText)}</Say>`;

  if (nextAction) {
    twiml += `
  <Redirect>${escapeXml(nextAction)}</Redirect>`;
  }

  twiml += `
</Response>`;

  return twiml;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function generateTwimlGatherInput(language: string = 'en', actionUrl: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" language="${language}" action="${escapeXml(actionUrl)}" method="POST" speechTimeout="auto">
    <Say voice="Polly.Joanna" language="${language}">Please speak after the tone.</Say>
  </Gather>
</Response>`;
}

/** Keep a real PSTN call alive; optional media stream when WSS_URL is set */
export function generateTwimlStream(language: string = 'en', wssUrl?: string): string {
  const lang = language || 'en';
  const voice = 'Polly.Joanna';

  if (wssUrl && !wssUrl.includes('localhost')) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Start>
    <Stream url="${escapeXml(wssUrl)}" track="both">
      <Parameter name="language" value="${escapeXml(lang)}"/>
    </Stream>
  </Start>
  <Say voice="${voice}" language="${lang}">Connected via Lingua Call. Translation is active.</Say>
  <Pause length="120"/>
</Response>`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${voice}" language="${lang}">Hello from Lingua Call. This is a live Twilio test call.</Say>
  <Pause length="120"/>
  <Say voice="${voice}" language="${lang}">Call ending. Goodbye.</Say>
</Response>`;
}
