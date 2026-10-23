import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { generateTranslatedSpeech } from '../services/textToSpeechService';
import { generateAndSaveTTS } from '../services/cartesiaService';
import { estimateProsodyFromSource } from '../services/prosodyService';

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
    const {
      text,
      language,
      voiceId,
      provider,
      sourceTranscript,
      sourceDuration,
      speed,
      volume,
      emotion,
    } = req.body;
    if (!text?.trim()) {
      res.status(400).json({ status: 'error', message: 'Text is required.' });
      return;
    }
    if (!voiceId) {
      res.status(400).json({ status: 'error', message: 'voiceId is required.' });
      return;
    }

    const targetLang = language || 'en';
    const durationSec =
      sourceDuration != null && Number.isFinite(Number(sourceDuration))
        ? Number(sourceDuration)
        : undefined;
    const estimated = estimateProsodyFromSource(
      (typeof sourceTranscript === 'string' && sourceTranscript.trim()) || text,
      durationSec,
    );
    const prosody = {
      speed: speed != null && Number.isFinite(Number(speed)) ? Number(speed) : estimated.speed,
      volume: volume != null && Number.isFinite(Number(volume)) ? Number(volume) : estimated.volume,
      emotion: typeof emotion === 'string' && emotion.trim() ? emotion.trim() : estimated.emotion,
    };

    console.log(
      `[TTS Preview] Matching source prosody: wpm≈${estimated.wpm} speed=${prosody.speed} emotion=${prosody.emotion}`,
    );

    let audioUrl = '';

    if (provider === 'elevenlabs') {
      audioUrl = await generateTranslatedSpeech(
        text,
        targetLang,
        'Default',
        'preset',
        undefined,
        voiceId,
        prosody,
      );
    } else if (provider === 'fishaudio') {
      const { synthesizeSpeech } = await import('../services/fishAudioClient');
      audioUrl = await synthesizeSpeech(text, voiceId);
    } else {
      const voiceConfig = { mode: 'id' as const, id: voiceId };
      audioUrl = await generateAndSaveTTS(text, targetLang, voiceConfig, prosody);
    }

    res.status(200).json({
      status: 'success',
      data: {
        audioUrl,
        prosody: {
          ...prosody,
          wpm: estimated.wpm,
          expressiveness: estimated.expressiveness,
        },
      },
    });
  } catch (err: any) {
    console.error('Voice preview TTS error:', err);
    res.status(500).json({ status: 'error', message: err.message });
  }
};
