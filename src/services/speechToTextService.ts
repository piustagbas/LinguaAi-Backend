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

  const errors: string[] = [];

  // Prefer Groq first — free + reliable; OpenAI often hits quota (429)
  // ── 1. Groq Cloud Whisper ─────────────────────────────────────────
  if (process.env.GROQ_API_KEY) {
    try {
      const text = await transcribeWithGroq(audioPath);
      if (text.trim()) {
        console.log(`[STT] Groq OK (${text.length} chars): "${text.slice(0, 80)}..."`);
        return text.trim();
      }
      errors.push('Groq returned empty text');
    } catch (err: any) {
      console.error('Groq STT failed:', err?.message || err);
      errors.push(`Groq: ${err?.message || err}`);
    }
  }

  // ── 2. OpenAI Whisper API ───────────────────────────────────────────
  if (process.env.OPENAI_API_KEY) {
    try {
      const text = await transcribeWithWhisper(audioPath);
      if (text.trim()) {
        console.log(`[STT] OpenAI Whisper OK (${text.length} chars)`);
        return text.trim();
      }
      errors.push('OpenAI Whisper returned empty text');
    } catch (err: any) {
      console.error('OpenAI Whisper STT failed:', err?.message || err);
      errors.push(`OpenAI: ${err?.message || err}`);
    }
  }

  // ── 3. Hugging Face Inference API (Whisper) — FREE fallback ───────
  if (process.env.HF_API_TOKEN) {
    try {
      const text = await transcribeWithHuggingFace(audioPath);
      if (text.trim()) {
        console.log(`[STT] HuggingFace OK (${text.length} chars)`);
        return text.trim();
      }
      errors.push('HuggingFace returned empty text');
    } catch (err: any) {
      console.error('HuggingFace STT failed:', err?.message || err);
      errors.push(`HuggingFace: ${err?.message || err}`);
    }
  }

  // ── 4. Google Cloud Speech-to-Text ──────────────────────────────────
  if (process.env.GOOGLE_TRANSLATE_API_KEY) {
    try {
      const text = await transcribeWithGoogle(audioPath);
      if (text.trim()) {
        console.log(`[STT] Google OK (${text.length} chars)`);
        return text.trim();
      }
      errors.push('Google STT returned empty text');
    } catch (err: any) {
      console.error('Google STT failed:', err?.message || err);
      errors.push(`Google: ${err?.message || err}`);
    }
  }

  // Never invent fake/random transcript text — fail clearly instead.
  throw new Error(
    `Speech-to-text failed for this recording. ${errors.slice(0, 2).join(' | ') || 'No STT provider configured.'}`,
  );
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

