import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { cloneVoice as cloneCartesiaVoice, listVoices } from '../services/cartesiaService';
import { cloneVoice as cloneElevenLabsVoice } from '../services/elevenLabsService';
import { cloneVoice as cloneFishAudioVoice } from '../services/fishAudioClient';

export const uploadVoice = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ status: 'error', message: 'No audio file provided.' });
      return;
    }

    const url = `${process.env.SERVER_URL}/uploads/voices/${req.file.filename}`;

    res.status(200).json({
      status: 'success',
      data: {
        url,
        filename: req.file.filename,
        name: req.body.name || 'My Voice',
      },
    });
  } catch (err: any) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

/**
 * Upload a sample and clone it for translated TTS.
 * Tries Cartesia → ElevenLabs → Fish Audio (Cartesia IVC requires a paid plan).
 */
export const cloneUploadedVoice = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ status: 'error', message: 'No audio file provided.' });
      return;
    }

    const name = (req.body.name as string) || `My Voice ${Date.now()}`;
    const language = (req.body.language as string) || 'en';
    const url = `${process.env.SERVER_URL}/uploads/voices/${req.file.filename}`;
    const errors: string[] = [];

    // 1) Cartesia (may 402 on free tier)
    if (process.env.CARTESIA_API_KEY) {
      try {
        const result = await cloneCartesiaVoice(req.file.path, language, name);
        res.status(200).json({
          status: 'success',
          data: { voiceId: result.id, provider: 'cartesia', url, filename: req.file.filename, name },
        });
        return;
      } catch (err: any) {
        errors.push(`cartesia: ${err.message}`);
        console.warn('[VoiceClone] Cartesia failed, trying ElevenLabs:', err.message);
      }
    }

    // 2) ElevenLabs Instant Voice Clone
    if (process.env.ELEVENLABS_API_KEY) {
      try {
        const result = await cloneElevenLabsVoice(req.file.path, name);
        res.status(200).json({
          status: 'success',
          data: { voiceId: result.voiceId, provider: 'elevenlabs', url, filename: req.file.filename, name },
        });
        return;
      } catch (err: any) {
        errors.push(`elevenlabs: ${err.message}`);
        console.warn('[VoiceClone] ElevenLabs failed, trying Fish Audio:', err.message);
      }
    }

    // 3) Fish Audio
    if (process.env.FISH_AUDIO_API_KEY) {
      try {
        const result = await cloneFishAudioVoice(req.file.path, name);
        res.status(200).json({
          status: 'success',
          data: { voiceId: result.model_id, provider: 'fishaudio', url, filename: req.file.filename, name },
        });
        return;
      } catch (err: any) {
        errors.push(`fishaudio: ${err.message}`);
        console.warn('[VoiceClone] Fish Audio failed:', err.message);
      }
    }

    res.status(502).json({
      status: 'error',
      message: 'Voice cloning failed on all providers. Cartesia cloning requires a paid plan; check ElevenLabs/Fish Audio keys.',
      errors,
    });
  } catch (err: any) {
    console.error('Voice clone failed:', err);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

export const getCartesiaVoices = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const voices = await listVoices();
    res.status(200).json({
      status: 'success',
      data: { voices },
    });
  } catch (err: any) {
    console.error('Failed to fetch Cartesia voices:', err);
    res.status(500).json({ status: 'error', message: err.message });
  }
};
