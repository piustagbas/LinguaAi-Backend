import fs from 'fs';
import path from 'path';

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  zh: 'Chinese',
  ja: 'Japanese',
  ko: 'Korean',
  ar: 'Arabic',
  hi: 'Hindi',
  ru: 'Russian',
  yo: 'Yoruba',
  ig: 'Igbo',
  ha: 'Hausa',
  efi: 'Efik',
  urh: 'Urhobo',
};

export async function transcribeAudio(
  audioPath: string,
  sourceLanguage: string,
): Promise<string> {
  if (!fs.existsSync(audioPath)) {
    throw new Error('Audio file not found');
  }

  const langName = sourceLanguage;

  // ── 1. OpenAI Whisper API ───────────────────────────────────────────
  if (process.env.OPENAI_API_KEY) {
    try {
      return await transcribeWithWhisper(audioPath);
    } catch (err) {
      console.error('OpenAI Whisper STT failed:', err);
    }
  }

  // ── 2. Groq Cloud Whisper — FREE, no payment method ───────────────
  if (process.env.GROQ_API_KEY) {
    try {
      return await transcribeWithGroq(audioPath);
    } catch (err) {
      console.error('Groq STT failed:', err);
    }
  }

  // ── 3. Hugging Face Inference API (Whisper) — FREE fallback ───────
  if (process.env.HF_API_TOKEN) {
    try {
      return await transcribeWithHuggingFace(audioPath);
    } catch (err) {
      console.error('HuggingFace STT failed:', err);
    }
  }

  // ── 4. Google Cloud Speech-to-Text ──────────────────────────────────
  if (process.env.GOOGLE_TRANSLATE_API_KEY) {
    try {
      return await transcribeWithGoogle(audioPath);
    } catch (err) {
      console.error('Google STT failed:', err);
    }
  }

  // ── 4. Mock simulation ─────────────────────────────────────────────
  console.warn(
    '⚠️ No STT API key configured. Set GROQ_API_KEY (free, no payment) or GOOGLE_TRANSLATE_API_KEY or OPENAI_API_KEY for real transcription.',
  );
  return mockTranscribe(langName);
}

// ── Groq Cloud Whisper (free, fast, no CC needed) ────────────────────
async function transcribeWithGroq(audioPath: string): Promise<string> {
  const ext = path.extname(audioPath).toLowerCase() || '.m4a';
  const mimeMap: Record<string, string> = { '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.webm': 'audio/webm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.aac': 'audio/aac' };
  const contentType = mimeMap[ext] || 'audio/mp4';

  const FormData = (await import('form-data')).default;
  const form = new FormData();
  const fileBuffer = fs.readFileSync(audioPath);
  form.append('file', fileBuffer, { filename: `audio${ext}`, contentType });
  form.append('model', 'whisper-large-v3-turbo');

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      ...form.getHeaders(),
    },
    body: form.getBuffer(),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Groq Whisper error (${res.status}): ${errText}`);
  }

  const data: any = await res.json();
  return (data.text || '').trim();
}

// ── Hugging Face Inference API (Whisper) — FREE ───────────────────────
async function transcribeWithHuggingFace(audioPath: string): Promise<string> {
  const audioBuffer = fs.readFileSync(audioPath);

  const res = await fetch(
    'https://api-inference.huggingface.co/models/openai/whisper-large-v3',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.HF_API_TOKEN}`,
        'Content-Type': 'audio/mpeg',
      },
      body: audioBuffer,
    },
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`HuggingFace Whisper error (${res.status}): ${err}`);
  }

  const data: any = await res.json();
  if (data.error) {
    throw new Error(`HuggingFace API error: ${data.error}`);
  }

  return (data.text || '').trim();
}

// ── Google Cloud Speech-to-Text ──────────────────────────────────────
async function transcribeWithGoogle(audioPath: string): Promise<string> {
  const audioBytes = fs.readFileSync(audioPath).toString('base64');

  const body = {
    config: {
      encoding: 'WEBM_OPUS' as const,
      sampleRateHertz: 48000,
      languageCode: 'en-US',
      model: 'latest_short',
      enableAutomaticPunctuation: true,
    },
    audio: { content: audioBytes },
  };

  const res = await fetch(
    `https://speech.googleapis.com/v1/speech:recognize?key=${process.env.GOOGLE_TRANSLATE_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Google STT error (${res.status}): ${err}`);
  }

  const data: any = await res.json();
  const transcript = data?.results
    ?.map((r: any) => r.alternatives?.[0]?.transcript || '')
    .join(' ')
    .trim();

  if (!transcript) {
    throw new Error('Google STT returned empty transcription');
  }
  return transcript;
}

// ── OpenAI Whisper API ───────────────────────────────────────────────
async function transcribeWithWhisper(audioPath: string): Promise<string> {
  const ext = path.extname(audioPath).toLowerCase() || '.m4a';
  const mimeMap: Record<string, string> = { '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.webm': 'audio/webm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.aac': 'audio/aac' };
  const contentType = mimeMap[ext] || 'audio/mp4';

  const FormData = (await import('form-data')).default;
  const form = new FormData();
  const fileBuffer = fs.readFileSync(audioPath);
  form.append('file', fileBuffer, { filename: `audio${ext}`, contentType });
  form.append('model', 'whisper-1');

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      ...form.getHeaders(),
    },
    body: form.getBuffer(),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Whisper API error (${res.status}): ${errText}`);
  }

  const data: any = await res.json();
  return (data.text || '').trim();
}

// ── Mock fallback ────────────────────────────────────────────────────
function mockTranscribe(sourceLanguage: string): string {
  const MOCK: Record<string, string> = {
    English: 'Hello, this is a recorded voice note. How are you doing today?',
    Spanish: 'Hola, esto es una nota de voz de prueba. ¿Cómo estás hoy?',
    French: 'Bonjour, ceci est un message vocal de test. Comment allez-vous ?',
    German: 'Hallo, dies ist eine Test-Sprachnotiz. Wie geht es Ihnen heute?',
  };
  return (
    MOCK[sourceLanguage] ||
    `[Simulated] This is a simulated transcription from ${sourceLanguage}.`
  );
}
