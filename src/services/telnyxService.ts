import Telnyx from 'telnyx';

export interface ProviderNumber {
  phoneNumber: string;
  friendlyName: string;
  id: string;
  locality?: string;
}

function getApiKey() {
  return process.env.TELNYX_API_KEY?.trim();
}

function getConfiguredPhone() {
  return process.env.TELNYX_PHONE_NUMBER?.trim();
}

const connectionId = () => process.env.TELNYX_CONNECTION_ID?.trim() || undefined;
const messagingProfileId = () => process.env.TELNYX_MESSAGING_PROFILE_ID?.trim() || undefined;

let cachedClient: Telnyx | null | undefined;

function getClient(): Telnyx | null {
  if (cachedClient !== undefined) return cachedClient;
  const apiKey = getApiKey();
  cachedClient = apiKey ? new Telnyx({ apiKey, publicKey: process.env.TELNYX_PUBLIC_KEY?.trim() || null }) : null;
  return cachedClient;
}

function requireClient(): Telnyx {
  const client = getClient();
  if (!client) {
    throw new Error('Telnyx is not configured. Set TELNYX_API_KEY in .env');
  }
  return client;
}

function apiBaseUrl(): string {
  const base = process.env.SERVER_URL;
  if (!base) {
    throw new Error('SERVER_URL is required for Telnyx webhooks');
  }
  return base.replace(/\/$/, '');
}

export const voiceWebhookUrl = () => `${apiBaseUrl()}/api/call/telnyx-voice`;
export const smsWebhookUrl = () => `${apiBaseUrl()}/api/call/telnyx-sms`;

/** Pulls the human-readable reason out of a Telnyx API error. */
function describeError(err: any): string {
  const detail = err?.error?.errors?.[0]?.detail || err?.error?.errors?.[0]?.title;
  return detail ? `Telnyx: ${detail}` : err?.message || 'Telnyx request failed';
}

/** Default E.164 number used as From for calls and SMS when a user has none. */
export function getDefaultPhoneNumber(): string {
  const phone = getConfiguredPhone();
  if (!phone) {
    throw new Error('TELNYX_PHONE_NUMBER is not set in .env');
  }
  return phone;
}

export function isTelnyxConfigured(): boolean {
  return !!(getApiKey() && getConfiguredPhone());
}

export function normalizePhone(phone: string): string {
  return phone.replace(/[\s()-]/g, '');
}

/** True for old fake signup numbers like "+1 (213) 555-1234" (always stored with parentheses). */
function isFakeVirtualNumber(phone?: string): boolean {
  if (!phone) return true;
  return /[()]/.test(phone) || !phone.startsWith('+');
}

/* ----------------------------- Owned numbers ----------------------------- */

const OWNED_CACHE_MS = 60_000;
let ownedCache: { at: number; numbers: ProviderNumber[] } | null = null;

export async function listOwnedNumbers(): Promise<ProviderNumber[]> {
  if (ownedCache && Date.now() - ownedCache.at < OWNED_CACHE_MS) return ownedCache.numbers;

  const page = await requireClient().phoneNumbers.list({ filter: { status: 'active' }, 'page[size]': 100 });
  const numbers = (page.data ?? [])
    .filter((n) => n.phone_number && n.id)
    .map((n) => ({ phoneNumber: n.phone_number!, friendlyName: n.phone_number!, id: n.id! }));
  ownedCache = { at: Date.now(), numbers };
  return numbers;
}

/**
 * Whether a number can be used as From on this Telnyx account. Numbers left
 * over from the old Twilio setup fail this check and get replaced.
 */
export async function isOwnedNumber(phone?: string): Promise<boolean> {
  if (!phone || isFakeVirtualNumber(phone)) return false;
  const normalized = normalizePhone(phone);
  if (normalized === normalizePhone(getConfiguredPhone() || '')) return true;
  try {
    return (await listOwnedNumbers()).some((n) => n.phoneNumber === normalized);
  } catch {
    return true;
  }
}

/* --------------------------- Search & purchase --------------------------- */

const COUNTRY_DIAL_PREFIX: Record<string, string> = {
  US: '+1', CA: '+1', GB: '+44', ES: '+34', FR: '+33', DE: '+49', NG: '+234',
  AU: '+61', IN: '+91', BR: '+55', JP: '+81', ZA: '+27',
};

export async function searchAvailableNumbers(country: string = 'US'): Promise<ProviderNumber[]> {
  const client = requireClient();
  const code = country.toUpperCase();
  const prefix = COUNTRY_DIAL_PREFIX[code];

  // Numbers already on the account come first so they can be assigned without buying.
  let owned: ProviderNumber[] = [];
  try {
    owned = (await listOwnedNumbers()).filter((n) => (prefix ? n.phoneNumber.startsWith(prefix) : false));
  } catch (err: any) {
    console.warn('Could not list owned Telnyx numbers:', describeError(err));
  }

  let inventory: ProviderNumber[] = [];
  try {
    const res = await client.availablePhoneNumbers.list({
      filter: { country_code: code, features: ['sms', 'voice'], limit: 10, best_effort: true },
    });
    inventory = (res.data ?? [])
      .filter((n) => n.phone_number)
      .map((n) => {
        const locality = n.region_information?.map((r: any) => r.region_name).filter(Boolean).join(', ');
        return { phoneNumber: n.phone_number!, friendlyName: n.phone_number!, id: n.phone_number!, locality };
      });
  } catch (err: any) {
    console.warn('Telnyx number search failed:', describeError(err));
  }

  const seen = new Set(owned.map((n) => n.phoneNumber));
  return [...owned, ...inventory.filter((n) => !seen.has(n.phoneNumber))];
}

export async function purchaseNumber(phoneNumber: string): Promise<ProviderNumber> {
  const client = requireClient();
  const normalized = normalizePhone(phoneNumber);

  const alreadyOwned = (await listOwnedNumbers().catch(() => [])).find((n) => n.phoneNumber === normalized);
  if (alreadyOwned || normalized === normalizePhone(getConfiguredPhone() || '')) {
    return alreadyOwned ?? { phoneNumber: normalized, friendlyName: normalized, id: 'default' };
  }

  try {
    const order = await client.numberOrders.create({
      phone_numbers: [{ phone_number: normalized }],
      connection_id: connectionId(),
      messaging_profile_id: messagingProfileId(),
    });
    ownedCache = null;
    return { phoneNumber: normalized, friendlyName: normalized, id: order.data?.id ?? normalized };
  } catch (err: any) {
    throw new Error(describeError(err));
  }
}

export async function releaseNumber(phoneNumber: string): Promise<void> {
  const normalized = normalizePhone(phoneNumber);
  if (!getClient() || normalized === normalizePhone(getConfiguredPhone() || '')) return;

  const owned = (await listOwnedNumbers()).find((n) => n.phoneNumber === normalized);
  if (!owned) return;
  await requireClient().phoneNumbers.delete(owned.id);
  ownedCache = null;
}

/**
 * Points the Messaging Profile (inbound SMS) and Call Control App (inbound
 * calls) at this server so webhooks keep working after each deploy.
 */
export async function configureWebhooks(): Promise<void> {
  if (!isTelnyxConfigured()) return;
  const client = requireClient();

  const profileId = messagingProfileId();
  if (profileId) {
    try {
      await client.messagingProfiles.update(profileId, { webhook_url: smsWebhookUrl(), webhook_api_version: '2' });
      console.log(`Telnyx messaging webhook: ${smsWebhookUrl()}`);
    } catch (err: any) {
      console.error('Failed to configure Telnyx messaging webhook:', describeError(err));
    }
  }

  const appId = connectionId();
  if (appId) {
    try {
      const app = await client.callControlApplications.retrieve(appId);
      await client.callControlApplications.update(appId, {
        application_name: app.data?.application_name || 'LinguaCall',
        webhook_event_url: voiceWebhookUrl(),
      });
      console.log(`Telnyx voice webhook: ${voiceWebhookUrl()}`);
    } catch (err: any) {
      console.error('Failed to configure Telnyx voice webhook:', describeError(err));
    }
  }
}

/* ------------------------------ Calls & SMS ------------------------------ */

/** Encodes data that Telnyx echoes back on every webhook for this call. */
export const encodeClientState = (data: Record<string, unknown>) =>
  Buffer.from(JSON.stringify(data)).toString('base64');

export function decodeClientState<T = Record<string, string>>(value?: string | null): T | null {
  if (!value) return null;
  try {
    return JSON.parse(Buffer.from(value, 'base64').toString('utf8')) as T;
  } catch {
    return null;
  }
}

/** Returns the Telnyx call_control_id. */
export async function initiateCall(from: string, to: string, clientState: Record<string, unknown>): Promise<string> {
  const appId = connectionId();
  if (!appId) {
    throw new Error('TELNYX_CONNECTION_ID is not set, so calls cannot be placed');
  }

  try {
    const call = await requireClient().calls.dial({
      connection_id: appId,
      from: normalizePhone(from) || getDefaultPhoneNumber(),
      to: normalizePhone(to),
      webhook_url: voiceWebhookUrl(),
      client_state: encodeClientState(clientState),
      time_limit_secs: 60 * 60,
    });
    const id = call.data?.call_control_id;
    if (!id) throw new Error('Telnyx did not return a call id');
    return id;
  } catch (err: any) {
    throw new Error(describeError(err));
  }
}

export async function answerCall(callControlId: string, clientState?: Record<string, unknown>): Promise<void> {
  await requireClient().calls.actions.answer(callControlId, clientState ? { client_state: encodeClientState(clientState) } : {});
}

export async function endCall(callControlId: string): Promise<void> {
  if (!callControlId) return;
  try {
    await requireClient().calls.actions.hangup(callControlId, {});
  } catch (err: any) {
    // The call may already be over; Telnyx returns 422 in that case.
    if (err?.status !== 422) throw new Error(describeError(err));
  }
}

const POLLY_VOICES: Array<[string, string]> = [
  ['es', 'Lupe'], ['fr', 'Celine'], ['de', 'Marlene'], ['it', 'Bianca'], ['pt', 'Camila'],
  ['ja', 'Mizuki'], ['ko', 'Seoyeon'], ['zh', 'Zhiyu'], ['ar', 'Zeina'], ['hi', 'Aditi'],
  ['ru', 'Tatyana'], ['nl', 'Lotte'],
];

export function voiceForLanguage(language: string = 'en'): string {
  const match = POLLY_VOICES.find(([prefix]) => language.startsWith(prefix));
  return `AWS.Polly.${match ? match[1] : 'Joanna'}`;
}

export async function speak(callControlId: string, text: string, language: string = 'en'): Promise<void> {
  await requireClient().calls.actions.speak(callControlId, {
    payload: text,
    voice: voiceForLanguage(language),
  });
}

/** Returns the Telnyx message id. */
export async function sendSms(to: string, body: string, from?: string): Promise<string> {
  try {
    const message = await requireClient().messages.send({
      from: normalizePhone(from || getDefaultPhoneNumber()),
      to: normalizePhone(to),
      text: body,
      ...(messagingProfileId() && { messaging_profile_id: messagingProfileId() }),
    });
    return message.data?.id ?? '';
  } catch (err: any) {
    throw new Error(describeError(err));
  }
}

/**
 * Verifies the Telnyx ed25519 signature when TELNYX_PUBLIC_KEY is set.
 * Without the key, webhooks are accepted unverified (fine for local dev).
 */
export async function verifyWebhook(rawBody: string | undefined, headers: Record<string, any>): Promise<boolean> {
  const key = process.env.TELNYX_PUBLIC_KEY?.trim();
  if (!key) return true;
  if (!rawBody) return false;
  try {
    await requireClient().webhooks.unwrap(rawBody, { headers, key });
    return true;
  } catch {
    return false;
  }
}
