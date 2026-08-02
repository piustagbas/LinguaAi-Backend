import fs from 'fs';
import path from 'path';

const CARTESIA_API_BASE = 'https://api.cartesia.ai';
const CARTESIA_VERSION = '2026-03-01';

const CARTESIA_TTS_DIR = path.join(__dirname, '../../uploads/tts');

if (!fs.existsSync(CARTESIA_TTS_DIR)) {
  fs.mkdirSync(CARTESIA_TTS_DIR, { recursive: true });
}

const CARTESIA_LANG_MAP: Record<string, string> = {
  en: 'en', es: 'es', fr: 'fr', de: 'de', it: 'it', pt: 'pt',
  zh: 'zh', ja: 'ja', ko: 'ko', ar: 'ar', hi: 'hi', ru: 'ru',
  nl: 'nl', pl: 'pl', tr: 'tr', sv: 'sv', da: 'da', fi: 'fi',
  cs: 'cs', el: 'el', he: 'he', hu: 'hu', id: 'id', ms: 'ms',
  'no': 'no', ro: 'ro', sk: 'sk', th: 'th', uk: 'uk', vi: 'vi',
  bn: 'bn', ta: 'ta', te: 'te', gu: 'gu', kn: 'kn', ml: 'ml',
  mr: 'mr', pa: 'pa', tl: 'tl', bg: 'bg', hr: 'hr', ka: 'ka',
};

function resolveLangCode(language: string): string {
  return CARTESIA_LANG_MAP[language] || language || 'en';
}

function getApiKey(): string {
  const key = process.env.CARTESIA_API_KEY;
  if (!key) {
    throw new Error('CARTESIA_API_KEY not configured in environment');
  }
  return key;
}

function getHeaders() {
  return {
    Authorization: `Bearer ${getApiKey()}`,
    'Cartesia-Version': CARTESIA_VERSION,
    'Content-Type': 'application/json',
  };
}

export interface CartesiaVoice {
  id: string;
  name: string;
}

export async function listVoices(): Promise<CartesiaVoice[]> {
  const allVoices: CartesiaVoice[] = [];
  let startingAfter: string | null = null;
  const limit = 100;

  while (true) {
    let url = `${CARTESIA_API_BASE}/voices?limit=${limit}`;
    if (startingAfter) url += `&starting_after=${startingAfter}`;

    console.log(`[Cartesia] Fetching voices from ${url}`);

    const res = await fetch(url, {
      method: 'GET',
      headers: getHeaders(),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error(`[Cartesia] List voices failed (${res.status}): ${errText}`);
      throw new Error(`Cartesia list voices error (${res.status}): ${errText}`);
    }

    const data: any = await res.json();
    console.log(`[Cartesia] Raw voices response (page):`, JSON.stringify(data).substring(0, 300));

    const page: CartesiaVoice[] = [];

    if (data?.data && Array.isArray(data.data)) {
      for (const v of data.data) {
        if (v.id && v.name) page.push({ id: v.id, name: v.name });
      }
      allVoices.push(...page);

      if (data.has_more && data.next_page) {
        startingAfter = data.next_page;
      } else {
        break;
      }
    } else if (Array.isArray(data)) {
      for (const v of data) {
        if (v.id && v.name) allVoices.push({ id: v.id, name: v.name });
      }
      break;
    } else {
      break;
    }
  }

  console.log(`[Cartesia] Found ${allVoices.length} voices total`);
  return allVoices;
}

export async function cloneVoice(
  audioPath: string,
  language: string = 'en',
  name?: string,
): Promise<{ id: string }> {
  if (!fs.existsSync(audioPath)) {
    throw new Error(`Audio file not found: ${audioPath}`);
  }

  const url = `${CARTESIA_API_BASE}/voices/clone`;
  console.log(`[Cartesia] Cloning voice from ${url}`);

  const audioBuffer = fs.readFileSync(audioPath);
  const formData = new FormData();
  const blob = new Blob([audioBuffer], { type: 'audio/m4a' });
  formData.append('clip', blob, 'clip.m4a');
  formData.append('name', name || `Clone_${Date.now()}`);
  formData.append('language', language);

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${getApiKey()}`,
      'Cartesia-Version': CARTESIA_VERSION,
    },
    body: formData,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Cartesia clone error (${res.status}): ${errText}`);
  }

  const data: any = await res.json();
  return { id: data.id };
}

export async function generateMultilingualTTS(
  text: string,
  targetLanguage: string,
  voiceConfig: { mode: 'id'; id: string },
): Promise<Buffer> {
  const langCode = resolveLangCode(targetLanguage);

  const body: any = {
    model_id: 'sonic-3.5',
    transcript: text,
    voice: voiceConfig,
    output_format: { container: 'mp3', sample_rate: 44100, bit_rate: 128000 },
    speed: 'normal',
    generation_config: { speed: 0.82, emotion: 'calm' },
  };

  // Only send language param when it's not English (voices speak English naturally)
  if (langCode !== 'en') {
    body.language = langCode;
  }

  const url = `${CARTESIA_API_BASE}/tts/bytes`;
  console.log(`[Cartesia] TTS request to ${url}`);

  const res = await fetch(url, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(body),
  });

  if (res.ok) {
    console.log(`[Cartesia] TTS succeeded`);
    const arrayBuffer = await res.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  const errText = await res.text();
  console.error(`[Cartesia] TTS failed (${res.status}): ${errText}`);

  throw new Error(`Cartesia TTS error (${res.status}): ${errText}`);
}

export async function generateAndSaveTTS(
  text: string,
  targetLanguage: string,
  voiceConfig: { mode: 'id'; id: string },
): Promise<string> {
  const buffer = await generateMultilingualTTS(text, targetLanguage, voiceConfig);

  const filename = `cartesia_${Date.now()}_${Math.round(Math.random() * 10000)}.mp3`;
  const filepath = path.join(CARTESIA_TTS_DIR, filename);

  fs.writeFileSync(filepath, buffer);

  return `/uploads/tts/${filename}`;
}
