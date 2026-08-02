import fs from 'fs';
import path from 'path';
import { getVoiceGender } from './voiceGenderMap';
import { synthesizeSpeech } from './fishAudioClient';

const TTS_DIR = path.join(__dirname, '../../uploads/tts');
if (!fs.existsSync(TTS_DIR)) {
  fs.mkdirSync(TTS_DIR, { recursive: true });
}

export interface SynthesisRequest {
  text: string;
  voiceName: string;
  fishAudioVoiceId?: string;
  elevenLabsVoiceId?: string;
  language?: string;
  stability?: number;
  similarityBoost?: number;
}

export interface SynthesisResponse {
  audioUrl: string;
  voiceName: string;
  gender: string;
}

export async function synthesize(req: SynthesisRequest): Promise<SynthesisResponse> {
  const {
    text,
    voiceName,
    fishAudioVoiceId,
    elevenLabsVoiceId,
    language = 'en',
    stability = 0.5,
    similarityBoost = 0.5,
  } = req;

  const filename = `tts_${Date.now()}_${Math.round(Math.random() * 10000)}.mp3`;
  const filepath = path.join(TTS_DIR, filename);

  // 1. Fish Audio (primary if API key and voice ID present)
  if (process.env.FISH_AUDIO_API_KEY && fishAudioVoiceId) {
    try {
      const audioUrl = await synthesizeSpeech(text, fishAudioVoiceId);
      return { audioUrl, voiceName, gender: getVoiceGender(voiceName) };
    } catch (err) {
      console.error('Fish Audio synthesis failed:', err);
    }
  }

  // 2. ElevenLabs (fallback)
  if (elevenLabsVoiceId && process.env.ELEVENLABS_API_KEY) {
    try {
      const audioUrl = await ttsWithElevenLabs(text, filepath, filename, elevenLabsVoiceId, stability, similarityBoost);
      return { audioUrl, voiceName, gender: getVoiceGender(voiceName) };
    } catch (err) {
      console.error('ElevenLabs fallback failed:', err);
    }
  }

  // 3. Try ElevenLabs preset voices by name
  const ELEVENLABS_PRESET_IDS: Record<string, string> = {
    'Male': 'pNInz6obpgDQGcFmaJgB',
    'Deep Voice': 'nPczCjzI2devNBz1zQrb',
    'Default': '21m00Tcm4TlvDq8ikWAM',
    'Female': '21m00Tcm4TlvDq8ikWAM',
  };
  if (ELEVENLABS_PRESET_IDS[voiceName] && process.env.ELEVENLABS_API_KEY) {
    try {
      const audioUrl = await ttsWithElevenLabs(text, filepath, filename, ELEVENLABS_PRESET_IDS[voiceName], stability, similarityBoost);
      return { audioUrl, voiceName, gender: getVoiceGender(voiceName) };
    } catch (err) {
      console.error('ElevenLabs preset fallback failed:', err);
    }
  }

  // 4. OpenAI TTS
  if (process.env.OPENAI_API_KEY) {
    try {
      const audioUrl = await ttsWithOpenAI(text, filepath, filename, voiceName);
      return { audioUrl, voiceName, gender: getVoiceGender(voiceName) };
    } catch (err) {
      console.error('OpenAI fallback failed:', err);
    }
  }

  // 5. Google Translate TTS (free fallback)
  try {
    const audioUrl = await ttsWithGoogle(text, language, filepath, filename);
    return { audioUrl, voiceName, gender: 'neutral' };
  } catch (err) {
    console.error('Google TTS fallback failed:', err);
    const audioUrl = generateSilentAudio(filepath, filename);
    return { audioUrl, voiceName, gender: 'neutral' };
  }
}

async function ttsWithElevenLabs(
  text: string,
  filepath: string,
  filename: string,
  voiceId: string,
  stability: number,
  similarityBoost: number,
): Promise<string> {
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
        model_id: 'eleven_turbo_v2_5',
        voice_settings: {
          stability,
          similarity_boost: similarityBoost,
          style: 0.2,
          use_speaker_boost: true,
        },
      }),
    },
  );

  if (!res.ok) {
    const errText = await res.text();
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
  voiceName: string,
): Promise<string> {
  const voice = OPENAI_VOICE_MAP[voiceName] || 'alloy';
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
    }
  }

  throw lastErr || new Error('OpenAI TTS exhausted all models');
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
    const client = url.startsWith('https') ? require('https') : require('http');
    client
      .get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res: any) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      })
      .on('error', reject);
  });
}
