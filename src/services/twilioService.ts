import twilio from 'twilio';

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const twilioPhoneNumber = process.env.TWILIO_PHONE_NUMBER;

const client = accountSid && authToken ? twilio(accountSid, authToken) : null;

export interface TwilioNumber {
  phoneNumber: string;
  friendlyName: string;
  sid: string;
}

const MOCK_NUMBERS: Record<string, TwilioNumber[]> = {
  US: [
    { phoneNumber: '+12135551234', friendlyName: '(213) 555-1234', sid: 'mock_us_1' },
    { phoneNumber: '+13105555678', friendlyName: '(310) 555-5678', sid: 'mock_us_2' },
    { phoneNumber: '+14155559012', friendlyName: '(415) 555-9012', sid: 'mock_us_3' },
  ],
  GB: [
    { phoneNumber: '+442079460123', friendlyName: '020 7946 0123', sid: 'mock_gb_1' },
    { phoneNumber: '+441619601456', friendlyName: '0161 960 1456', sid: 'mock_gb_2' },
  ],
  ES: [
    { phoneNumber: '+34911234567', friendlyName: '911 23 45 67', sid: 'mock_es_1' },
    { phoneNumber: '+34931234567', friendlyName: '931 23 45 67', sid: 'mock_es_2' },
  ],
  FR: [
    { phoneNumber: '+33123456789', friendlyName: '01 23 45 67 89', sid: 'mock_fr_1' },
    { phoneNumber: '+33612345678', friendlyName: '06 12 34 56 78', sid: 'mock_fr_2' },
  ],
  DE: [
    { phoneNumber: '+493012345678', friendlyName: '030 12345678', sid: 'mock_de_1' },
    { phoneNumber: '+498912345678', friendlyName: '089 12345678', sid: 'mock_de_2' },
  ],
  NG: [
    { phoneNumber: '+2348012345678', friendlyName: '0801 234 5678', sid: 'mock_ng_1' },
    { phoneNumber: '+2348023456789', friendlyName: '0802 345 6789', sid: 'mock_ng_2' },
  ],
  CA: [
    { phoneNumber: '+14165550198', friendlyName: '(416) 555-0198', sid: 'mock_ca_1' },
    { phoneNumber: '+16045550198', friendlyName: '(604) 555-0198', sid: 'mock_ca_2' },
  ],
  AU: [
    { phoneNumber: '+61212345678', friendlyName: '02 1234 5678', sid: 'mock_au_1' },
    { phoneNumber: '+61312345678', friendlyName: '03 1234 5678', sid: 'mock_au_2' },
  ],
  IN: [
    { phoneNumber: '+911234567890', friendlyName: '12345 67890', sid: 'mock_in_1' },
    { phoneNumber: '+912234567890', friendlyName: '22345 67890', sid: 'mock_in_2' },
  ],
  BR: [
    { phoneNumber: '+5511912345678', friendlyName: '(11) 91234-5678', sid: 'mock_br_1' },
    { phoneNumber: '+5521987654321', friendlyName: '(21) 98765-4321', sid: 'mock_br_2' },
  ],
  JP: [
    { phoneNumber: '+81312345678', friendlyName: '03-1234-5678', sid: 'mock_jp_1' },
    { phoneNumber: '+81612345678', friendlyName: '06-1234-5678', sid: 'mock_jp_2' },
  ],
  ZA: [
    { phoneNumber: '+27101234567', friendlyName: '010 123 4567', sid: 'mock_za_1' },
    { phoneNumber: '+27211234567', friendlyName: '021 123 4567', sid: 'mock_za_2' },
  ],
};

export async function searchAvailableNumbers(country: string = 'US'): Promise<TwilioNumber[]> {
  if (!client) {
    console.warn('Twilio not configured. Returning mock numbers.');
    return MOCK_NUMBERS[country] || MOCK_NUMBERS['US'];
  }

  const availableNumbers = await client.availablePhoneNumbers(country).local.list({
    limit: 10,
    voiceEnabled: true,
    smsEnabled: true,
  });

  return availableNumbers.map((num: any) => ({
    phoneNumber: num.phoneNumber,
    friendlyName: num.friendlyName,
    sid: num.sid,
  }));
}

export async function purchaseNumber(phoneNumber: string): Promise<TwilioNumber> {
  if (!client) {
    console.warn(`Twilio not configured. Simulating purchase of ${phoneNumber}`);
    return {
      phoneNumber,
      friendlyName: phoneNumber,
      sid: `mock_${Date.now()}`,
    };
  }

  try {
    const purchased = await client.incomingPhoneNumbers.create({
      phoneNumber,
      voiceUrl: `${process.env.SERVER_URL || 'https://example.com'}/api/calls/twilio-voice`,
      smsUrl: `${process.env.SERVER_URL || 'https://example.com'}/api/calls/twilio-sms`,
    });

    return {
      phoneNumber: purchased.phoneNumber,
      friendlyName: purchased.friendlyName,
      sid: purchased.sid,
    };
  } catch (error: any) {
    console.error('Twilio purchase failed:', error.message);
    console.warn(`Simulating purchase of ${phoneNumber}`);
    return {
      phoneNumber,
      friendlyName: phoneNumber,
      sid: `mock_${Date.now()}`,
    };
  }
}

export async function releaseNumber(numberSid: string): Promise<void> {
  if (!client) {
    console.warn(`Twilio not configured. Simulating release of ${numberSid}`);
    return;
  }

  await client.incomingPhoneNumbers(numberSid).remove();
}

export async function initiateCall(
  from: string,
  to: string,
  callbackUrl: string,
): Promise<string | null> {
  if (!client) {
    console.warn(`Twilio not configured. Simulating call from ${from} to ${to}`);
    return `CA_mock_${Date.now()}`;
  }

  try {
    const call = await client.calls.create({
      from,
      to,
      url: callbackUrl,
      statusCallback: `${process.env.SERVER_URL}/api/calls/twilio-status`,
      statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
    });
    return call.sid;
  } catch (error: any) {
    console.error('Twilio call failed:', error.message);
    console.warn('Falling back to mock call.');
    return `CA_mock_${Date.now()}`;
  }
}

export async function endCall(callSid: string): Promise<void> {
  if (!client) {
    console.warn(`Twilio not configured. Simulating end of call ${callSid}`);
    return;
  }

  await client.calls(callSid).update({ status: 'completed' });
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

export function generateTwimlStream(language: string = 'en', wssUrl: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Start>
    <Stream url="${escapeXml(wssUrl)}" track="both">
      <Parameter name="language" value="${language}"/>
    </Stream>
  </Start>
  <Say voice="Polly.Joanna" language="${language}">Connected. Translation is active.</Say>
  <Pause length="60"/>
</Response>`;
}
