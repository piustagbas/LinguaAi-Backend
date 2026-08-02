import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { synthesize } from '../services/fishAudioService';
import { cloneVoice } from '../services/fishAudioClient';
import path from 'path';
import fs from 'fs';
import os from 'os';

const TMP_DIR = path.join(os.tmpdir(), 'fishaudio-clones');
if (!fs.existsSync(TMP_DIR)) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
}

export const synthesizeHandler = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { text, voiceName, fishAudioVoiceId, elevenLabsVoiceId, language, stability, similarityBoost } = req.body;

    if (!text?.trim()) {
      res.status(400).json({ status: 'error', message: 'Text is required.' });
      return;
    }
    if (!voiceName) {
      res.status(400).json({ status: 'error', message: 'voiceName is required.' });
      return;
    }

    const result = await synthesize({
      text,
      voiceName,
      fishAudioVoiceId,
      elevenLabsVoiceId,
      language: language || 'en',
      stability: stability !== undefined ? Number(stability) : 0.5,
      similarityBoost: similarityBoost !== undefined ? Number(similarityBoost) : 0.5,
    });

    res.status(200).json({
      status: 'success',
      data: result,
    });
  } catch (err: any) {
    console.error('Fish Audio synthesis error:', err);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

export const cloneVoiceHandler = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ status: 'error', message: 'No audio file provided.' });
      return;
    }

    const name = req.body.name || 'My Voice';

    if (!process.env.FISH_AUDIO_API_KEY) {
      res.status(400).json({ status: 'error', message: 'FISH_AUDIO_API_KEY not configured. Voice cloning requires a Fish Audio API key.' });
      return;
    }

    const result = await cloneVoice(req.file.path, name);

    res.status(200).json({
      status: 'success',
      data: {
        voice_id: result.model_id,
        status: result.status,
        name,
      },
    });
  } catch (err: any) {
    console.error('Fish Audio clone error:', err);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

export const cloneUploadedVoiceHandler = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { filename, name } = req.body;
    if (!filename) {
      res.status(400).json({ status: 'error', message: 'filename is required.' });
      return;
    }

    const voicePath = path.join(__dirname, '../../uploads/voices', filename);
    if (!fs.existsSync(voicePath)) {
      res.status(404).json({ status: 'error', message: `File not found: ${filename}` });
      return;
    }

    const voiceName = name || filename.replace(/^voice_\d+_\d+\./, 'My Voice ');
    const result = await cloneVoice(voicePath, voiceName);

    res.status(200).json({
      status: 'success',
      data: {
        voice_id: result.model_id,
        status: result.status,
        name: voiceName,
      },
    });
  } catch (err: any) {
    console.error('Fish Audio clone from uploaded error:', err);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

export const cloneFromBase64Handler = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { audioBase64, name, mimeType } = req.body;
    if (!audioBase64) {
      res.status(400).json({ status: 'error', message: 'audioBase64 is required.' });
      return;
    }
    if (!process.env.FISH_AUDIO_API_KEY) {
      res.status(400).json({ status: 'error', message: 'FISH_AUDIO_API_KEY not configured.' });
      return;
    }

    const ext = mimeType?.includes('wav') ? '.wav' : '.m4a';
    const tmpFile = path.join(TMP_DIR, `clone_${Date.now()}_${Math.round(Math.random() * 10000)}${ext}`);
    fs.writeFileSync(tmpFile, Buffer.from(audioBase64, 'base64'));

    const voiceName = name || 'My Voice';
    const result = await cloneVoice(tmpFile, voiceName);

    fs.unlink(tmpFile, () => {});

    res.status(200).json({
      status: 'success',
      data: {
        voice_id: result.model_id,
        status: result.status,
        name: voiceName,
      },
    });
  } catch (err: any) {
    console.error('Fish Audio base64 clone error:', err);
    res.status(500).json({ status: 'error', message: err.message });
  }
};
