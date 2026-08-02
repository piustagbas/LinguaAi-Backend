import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { generateTranslatedSpeech } from '../services/textToSpeechService';
import { generateAndSaveTTS } from '../services/cartesiaService';

export const generateTts = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { text, voiceStyle } = req.body;
    if (!text?.trim()) {
      res.status(400).json({ status: 'error', message: 'Text is required.' });
      return;
    }

    const audioUrl = await generateTranslatedSpeech(text, 'English', voiceStyle || 'Alloy');

    res.status(200).json({
      status: 'success',
      data: { audioUrl },
    });
  } catch (err: any) {
    console.error('TTS error:', err);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

export const generateCartesiaPreview = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { text, language, voiceId, provider } = req.body;
    if (!text?.trim()) {
      res.status(400).json({ status: 'error', message: 'Text is required.' });
      return;
    }
    if (!voiceId) {
      res.status(400).json({ status: 'error', message: 'voiceId is required.' });
      return;
    }

    const targetLang = language || 'en';
    let audioUrl = '';

    if (provider === 'elevenlabs') {
      audioUrl = await generateTranslatedSpeech(text, targetLang, 'Default', 'preset', undefined, voiceId);
    } else if (provider === 'fishaudio') {
      const { synthesizeSpeech } = await import('../services/fishAudioClient');
      audioUrl = await synthesizeSpeech(text, voiceId);
    } else {
      const voiceConfig = { mode: 'id' as const, id: voiceId };
      audioUrl = await generateAndSaveTTS(text, targetLang, voiceConfig);
    }

    res.status(200).json({
      status: 'success',
      data: { audioUrl },
    });
  } catch (err: any) {
    console.error('Voice preview TTS error:', err);
    res.status(500).json({ status: 'error', message: err.message });
  }
};
