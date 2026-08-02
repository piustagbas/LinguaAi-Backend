import fs from 'fs';
import path from 'path';
import FormData from 'form-data';

const API_BASE = 'https://api.fish.audio';
const UPLOADS_DIR = path.join(__dirname, '../../uploads/fishaudio');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const TTS_MODEL = 's2.1-pro-free';

function getApiKey(): string {
  const key = process.env.FISH_AUDIO_API_KEY;
  if (!key) throw new Error('FISH_AUDIO_API_KEY not configured');
  return key;
}

export interface FishAudioCloneResult {
  model_id: string;
  status: string;
}

export async function cloneVoice(
  audioPath: string,
  name: string,
): Promise<FishAudioCloneResult> {
  const form = new FormData();
  const fileBuffer = fs.readFileSync(audioPath);
  const ext = path.extname(audioPath).toLowerCase() || '.m4a';

  form.append('voices', fileBuffer, {
    filename: `voice${ext}`,
    contentType:
      ext === '.mp3' ? 'audio/mpeg' :
      ext === '.wav' ? 'audio/wav' :
      ext === '.mp4' ? 'audio/mp4' :
      'audio/m4a',
  });
  form.append('name', name);
  form.append('title', name);
  form.append('type', 'tts');
  form.append('train_mode', 'fast');
  form.append('visibility', 'private');

  const res = await fetch(`${API_BASE}/model`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${getApiKey()}`,
      ...form.getHeaders(),
    },
    body: form.getBuffer(),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Fish Audio clone error (${res.status}): ${err}`);
  }

  const data: any = await res.json();
  console.log('Fish Audio clone response:', JSON.stringify(data));
  return {
    model_id: data._id || data.model_id || data.id,
    status: data.state || 'ready',
  };
}

export async function synthesizeSpeech(
  text: string,
  referenceId: string,
): Promise<string> {
  const filename = `fishaudio_${Date.now()}_${Math.round(Math.random() * 10000)}.mp3`;
  const filepath = path.join(UPLOADS_DIR, filename);

  const res = await fetch(`${API_BASE}/v1/tts`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${getApiKey()}`,
      'Content-Type': 'application/json',
      'model': TTS_MODEL,
    },
    body: JSON.stringify({
      text,
      reference_id: referenceId,
      format: 'mp3',
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Fish Audio TTS error (${res.status}): ${err}`);
  }

  const arrayBuffer = await res.arrayBuffer();
  fs.writeFileSync(filepath, Buffer.from(arrayBuffer));
  return `/uploads/fishaudio/${filename}`;
}
