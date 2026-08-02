import fs from 'fs';
import path from 'path';
import FormData from 'form-data';

const API_BASE = 'https://api.elevenlabs.io/v1';

function getApiKey(): string {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error('ELEVENLABS_API_KEY not configured');
  return key;
}

export async function cloneVoice(
  audioPath: string,
  name: string,
): Promise<{ voiceId: string }> {
  if (!fs.existsSync(audioPath)) {
    throw new Error(`Audio file not found: ${audioPath}`);
  }

  const form = new FormData();
  const fileBuffer = fs.readFileSync(audioPath);
  const ext = path.extname(audioPath).toLowerCase() || '.m4a';
  const contentType =
    ext === '.mp3' ? 'audio/mpeg' :
    ext === '.wav' ? 'audio/wav' :
    ext === '.ogg' ? 'audio/ogg' :
    'audio/m4a';

  form.append('name', name);
  form.append('files', fileBuffer, {
    filename: `sample${ext}`,
    contentType,
  });
  form.append('remove_background_noise', 'true');

  const res = await fetch(`${API_BASE}/voices/add`, {
    method: 'POST',
    headers: {
      'xi-api-key': getApiKey(),
      ...form.getHeaders(),
    },
    body: form.getBuffer() as any,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`ElevenLabs clone error (${res.status}): ${errText}`);
  }

  const data: any = await res.json();
  if (!data.voice_id) {
    throw new Error('ElevenLabs clone returned no voice_id');
  }
  return { voiceId: data.voice_id };
}
