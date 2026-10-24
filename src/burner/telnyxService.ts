import Telnyx, { APIError } from 'telnyx';
import { isSimulationMode, telnyxConfig } from './config';

/**
 * Thin wrapper around the official Telnyx SDK. In simulation mode
 * (no TELNYX_API_KEY) it returns fake IDs instead of hitting the network.
 */

let client: Telnyx | null = null;

function getClient(): Telnyx {
  if (!client) client = new Telnyx({ apiKey: telnyxConfig.apiKey });
  return client;
}

export interface SendResult {
  providerId: string;
  simulated: boolean;
}

export class TelnyxSendError extends Error {
  constructor(message: string, public readonly status = 502) {
    super(message);
  }
}

function toSendError(err: unknown): TelnyxSendError {
  if (err instanceof APIError) {
    const body = err.error as { errors?: Array<{ detail?: string; title?: string }> } | undefined;
    const detail = body?.errors?.[0]?.detail || body?.errors?.[0]?.title || err.message;
    return new TelnyxSendError(`Telnyx rejected the request: ${detail}`);
  }
  return new TelnyxSendError(`Telnyx request failed: ${(err as Error).message}`);
}

export async function sendSms(from: string, to: string, text: string): Promise<SendResult> {
  if (isSimulationMode()) {
    return { providerId: `sim-sms-${Date.now()}`, simulated: true };
  }

  try {
    const response = await getClient().messages.send({
      from,
      to,
      text,
      ...(telnyxConfig.messagingProfileId && { messaging_profile_id: telnyxConfig.messagingProfileId }),
    });
    return { providerId: response.data?.id ?? 'unknown', simulated: false };
  } catch (err) {
    throw toSendError(err);
  }
}

/**
 * Places an outbound call through a Telnyx Call Control App. Telnyx dials the
 * destination; audio handling is done by your Call Control webhooks.
 */
export async function placeCall(from: string, to: string): Promise<SendResult> {
  if (isSimulationMode()) {
    return { providerId: `sim-call-${Date.now()}`, simulated: true };
  }
  if (!telnyxConfig.connectionId) {
    throw new TelnyxSendError('TELNYX_CONNECTION_ID is not set, so outbound calls are unavailable.', 503);
  }

  try {
    const response = await getClient().calls.dial({ connection_id: telnyxConfig.connectionId, from, to });
    return { providerId: response.data?.call_control_id ?? 'unknown', simulated: false };
  } catch (err) {
    throw toSendError(err);
  }
}
