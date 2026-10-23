import fs from 'fs';
import path from 'path';
import https from 'https';
import http from 'http';
import { execSync } from 'child_process';

const TTS_DIR = path.join(__dirname, '../../uploads/tts');
const COQUI_MODELS_DIR = path.join(__dirname, '../../uploads/coqui_models');
const LANGUAGE_CODES: Record<string, string> = {
  'English': 'en',
  'Spanish': 'es',
  'French': 'fr',
  'German': 'de',
  'Italian': 'it',
  'Portuguese': 'pt',
  'Chinese': 'zh-CN',
  'Japanese': 'ja',
  'Korean': 'ko',
  'Arabic': 'ar',
  'Hindi': 'hi',
  'Russian': 'ru',
  'Dutch': 'nl',
  'Swedish': 'sv',
  'Norwegian': 'no',
  'Danish': 'da',
  'Finnish': 'fi',
  'Polish': 'pl',
  'Czech': 'cs',
  'Turkish': 'tr',
  'Greek': 'el',
  'Hebrew': 'he',
  'Thai': 'th',
  'Vietnamese': 'vi',
  'Indonesian': 'id',
  'Malay': 'ms',
  'Yoruba': 'yo',
  'Igbo': 'ig',
  'Hausa': 'ha',
  'Efik': 'efi',
  'Urhobo': 'urh',
};

// Reverse map: ISO code -> full name (so ISO codes like 'es' also work)
const CODE_TO_LANGUAGE: Record<string, string> = {};
for (const [name, code] of Object.entries(LANGUAGE_CODES)) {
  CODE_TO_LANGUAGE[code] = name;
}
CODE_TO_LANGUAGE['zh'] = 'Chinese';
CODE_TO_LANGUAGE['zh-cn'] = 'Chinese';
CODE_TO_LANGUAGE['zh-tw'] = 'Chinese';

function resolveLanguageName(lang: string): string {
  if (!lang) return 'English';
  if (LANGUAGE_CODES[lang]) return lang;
  if (CODE_TO_LANGUAGE[lang]) return CODE_TO_LANGUAGE[lang];
  const lower = lang.toLowerCase();
  if (CODE_TO_LANGUAGE[lower]) return CODE_TO_LANGUAGE[lower];
  if (lower.startsWith('zh')) return 'Chinese';
  return CODE_TO_LANGUAGE[lower.split('-')[0]] || 'English';
}

export type VoiceType = 'preset' | 'custom';

export type SpeechProsody = {
  speed?: number;
  volume?: number;
  emotion?: string;
  expressiveness?: number;
};

export async function generateTranslatedSpeech(
  text: string,
  targetLanguage: string,
  voiceStyle?: string,
  voiceType?: VoiceType,
  customModelPath?: string,
  elevenLabsVoiceId?: string,
  prosody?: SpeechProsody,
): Promise<string> {
  if (!fs.existsSync(TTS_DIR)) {
    fs.mkdirSync(TTS_DIR, { recursive: true });
  }

  const resolvedLang = resolveLanguageName(targetLanguage);
  const langCode = LANGUAGE_CODES[resolvedLang] || 'en';
  const filename = `tts_${Date.now()}_${Math.round(Math.random() * 10000)}.mp3`;
  const filepath = path.join(TTS_DIR, filename);

  // ── Cloned / explicit ElevenLabs voice ID (highest priority) ────
  if (elevenLabsVoiceId && process.env.ELEVENLABS_API_KEY) {
    try {
      return await ttsWithElevenLabs(
        text,
        langCode,
        filepath,
        filename,
        voiceStyle,
        elevenLabsVoiceId,
        prosody,
      );
    } catch (err) {
      console.error('ElevenLabs TTS (with voice ID) failed:', err);
    }
  }

  // ── ElevenLabs preset voices (Male, Deep Voice) ─────────────────
  const ELEVENLABS_PRESET_IDS: Record<string, string> = {
    'Male': 'pNInz6obpgDQGcFmaJgB',
    'Deep Voice': 'nPczCjzI2devNBz1zQrb',
  };
  if (voiceStyle && ELEVENLABS_PRESET_IDS[voiceStyle] && process.env.ELEVENLABS_API_KEY) {
    try {
      return await ttsWithElevenLabs(text, langCode, filepath, filename, voiceStyle, undefined, prosody);
    } catch (err) {
      console.error('ElevenLabs TTS failed, falling back:', err);
    }
  }

  // ── OpenAI TTS (preferred for OpenAI voices) ─────────────────────
  if (process.env.OPENAI_API_KEY) {
    const isOpenAiVoice = voiceStyle ? !!OPENAI_VOICE_MAP[voiceStyle] : false;
    if (isOpenAiVoice || !process.env.ELEVENLABS_API_KEY) {
      try {
        return await ttsWithOpenAI(text, filepath, filename, voiceStyle);
      } catch (err) {
        console.error('OpenAI TTS failed:', err);
      }
    }
  }

  // ── OpenAI TTS (fallback path for non-OpenAI voices) ────────────
  if (process.env.OPENAI_API_KEY) {
    try {
      return await ttsWithOpenAI(text, filepath, filename, voiceStyle);
    } catch (err) {
      console.error('OpenAI TTS failed:', err);
    }
  }

  // ── Custom voice via Coqui TTS ──────────────────────────────────
  if (voiceType === 'custom') {
    try {
      return await ttsWithCoqui(text, langCode, filepath, filename, customModelPath);
    } catch (err) {
      console.error('Coqui TTS failed, falling back to preset TTS:', err);
    }
  }

  // ── Preset ElevenLabs TTS (uses voiceStyle for voice selection) ─
  if (process.env.ELEVENLABS_API_KEY) {
    try {
      return await ttsWithElevenLabs(text, langCode, filepath, filename, voiceStyle);
    } catch (err) {
      console.error('ElevenLabs TTS failed, falling back to Google TTS:', err);
    }
  }

  // ── Free: Google Translate TTS (no API key needed) ──────────────
  try {
    return await ttsWithGoogle(text, langCode, filepath, filename);
  } catch (err) {
    console.error('Google TTS failed, generating silent audio:', err);
    return generateSilentAudio(filepath, filename);
  }
}

async function ttsWithGoogle(
  text: string,
  langCode: string,
  filepath: string,
  filename: string,
): Promise<string> {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text.slice(0, 200))}&tl=${langCode}&client=tw-ob`;

  const buffer = await fetchAudioBuffer(url);
  fs.writeFileSync(filepath, buffer);

  return `/uploads/tts/${filename}`;
}

async function ttsWithElevenLabs(
  text: string,
  _langCode: string,
  filepath: string,
  filename: string,
  voiceStyle?: string,
  directVoiceId?: string,
  prosody?: SpeechProsody,
): Promise<string> {
  // If a direct voice ID is provided, use it (for cloned/custom voices)
  let voiceId = directVoiceId;

  if (!voiceId) {
    // Map voice style to ElevenLabs voice ID
    const PRESET_IDS: Record<string, string> = {
      'Default': '21m00Tcm4TlvDq8ikWAM',
      'Male': 'pNInz6obpgDQGcFmaJgB',
      'Female': '21m00Tcm4TlvDq8ikWAM',
      'Deep Voice': 'nPczCjzI2devNBz1zQrb',
      'High Voice': 'LcfcDJNUP1GQjkzn1xUU',
      'Robotic Voice': 'ODd5ICjkQN4exC0SAOsO',
    };
    voiceId = PRESET_IDS[voiceStyle || ''] || process.env.ELEVENLABS_VOICE_ID || '21m00Tcm4TlvDq8ikWAM';
  }

  const expressiveness = Math.max(0.2, Math.min(0.95, prosody?.expressiveness ?? 0.5));
  // Lower stability = more texture/variation; higher style = more mood
  const stability = Math.max(0.15, Math.min(0.75, 0.72 - expressiveness * 0.4));
  const style = Math.max(0, Math.min(1, expressiveness * 0.85));
  const similarityBoost = Math.max(0.65, Math.min(0.95, 0.7 + (1 - expressiveness) * 0.15));
  // ElevenLabs speed is typically 0.7–1.2 range on newer models
  const speed = Math.max(0.7, Math.min(1.2, prosody?.speed ?? 1.0));

  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'xi-api-key': process.env.ELEVENLABS_API_KEY!,
      },
      body: JSON.stringify({
        text,
        // Multilingual model so cloned voices can speak translated text
        model_id: 'eleven_multilingual_v2',
        voice_settings: {
          stability,
          similarity_boost: similarityBoost,
          style,
          use_speaker_boost: true,
        },
        // Prefer matching original tempo when the API accepts it
        ...(speed !== 1 ? { speed } : {}),
      }),
    },
  );

  if (!res.ok) {
    const errText = await res.text();
    // Retry without speed if rejected
    if (res.status === 400 && /speed/i.test(errText)) {
      const retry = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'xi-api-key': process.env.ELEVENLABS_API_KEY!,
          },
          body: JSON.stringify({
            text,
            model_id: 'eleven_multilingual_v2',
            voice_settings: {
              stability,
              similarity_boost: similarityBoost,
              style,
              use_speaker_boost: true,
            },
          }),
        },
      );
      if (!retry.ok) {
        throw new Error(`ElevenLabs API error (${retry.status}): ${await retry.text()}`);
      }
      const arrayBuffer = await retry.arrayBuffer();
      fs.writeFileSync(filepath, Buffer.from(arrayBuffer));
      return `/uploads/tts/${filename}`;
    }
    throw new Error(`ElevenLabs API error (${res.status}): ${errText}`);
  }

  const arrayBuffer = await res.arrayBuffer();
  fs.writeFileSync(filepath, Buffer.from(arrayBuffer));

  return `/uploads/tts/${filename}`;
}

const OPENAI_VOICE_MAP: Record<string, string> = {
  'Onyx': 'onyx',
  'Echo': 'echo',
  'Sage': 'sage',
  'Cedar': 'cedar',
  'Verse': 'verse',
  'Fable': 'fable',
  'Nova': 'nova',
  'Shimmer': 'shimmer',
  'Alloy': 'alloy',
  'Coral': 'coral',
  'Ash': 'ash',
  'Ballad': 'ballad',
  'Marin': 'marin',
};

async function ttsWithOpenAI(
  text: string,
  filepath: string,
  filename: string,
  voiceStyle?: string,
): Promise<string> {
  const voice = OPENAI_VOICE_MAP[voiceStyle || ''] || 'alloy';

  // Try tts-1-hd first (higher quality), fall back to tts-1
  const modelsToTry = ['tts-1-hd', 'tts-1'];
  let lastErr: Error | null = null;

  for (const model of modelsToTry) {
    try {
      const res = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${process.env.OPENAI_API_KEY!}`,
        },
        body: JSON.stringify({
          model,
          input: text,
          voice,
          response_format: 'mp3',
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`OpenAI TTS error (${res.status}) model=${model}: ${errText}`);
      }

      const arrayBuffer = await res.arrayBuffer();
      fs.writeFileSync(filepath, Buffer.from(arrayBuffer));

      return `/uploads/tts/${filename}`;
    } catch (err: any) {
      lastErr = err;
      console.warn(`OpenAI TTS failed with ${model}, trying next:`, err.message);
    }
  }

  throw lastErr || new Error('OpenAI TTS exhausted all models');
}

async function ttsWithCoqui(
  text: string,
  _langCode: string,
  filepath: string,
  filename: string,
  customModelPath?: string,
): Promise<string> {
  const modelDir = customModelPath || COQUI_MODELS_DIR;
  if (!fs.existsSync(modelDir)) {
    throw new Error(`Coqui model directory not found: ${modelDir}`);
  }

  const scriptPath = path.join(__dirname, '../../scripts/coqui_synthesize.py');
  const escapedText = text.replace(/'/g, "'\\''");

  execSync(
    `python3 '${scriptPath}' --text '${escapedText}' --model-dir '${modelDir}' --output '${filepath}'`,
    { timeout: 30000 },
  );

  return `/uploads/tts/${filename}`;
}

function generateSilentAudio(filepath: string, filename: string): string {
  const sampleRate = 8000;
  const durationSec = 1;
  const numSamples = sampleRate * durationSec;
  const dataSize = numSamples;
  const headerSize = 44;
  const buffer = Buffer.alloc(headerSize + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate, 28);
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  fs.writeFileSync(filepath, buffer);
  return `/uploads/tts/${filename}`;
}

function fetchAudioBuffer(url: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? https : http;
    client
      .get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      })
      .on('error', reject);
  });
}
