import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { transcribeAudio } from '../services/speechToTextService';

export const transcribeAudioFile = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ status: 'error', message: 'No audio file provided.' });
      return;
    }

    const sourceLanguage = req.body.sourceLanguage || 'English';
    const audioPath = req.file.path;

    const transcription = await transcribeAudio(audioPath, sourceLanguage);

    res.status(200).json({
      status: 'success',
      data: {
        transcription,
        sourceLanguage,
      },
    });
  } catch (err: any) {
    console.error('STT error:', err);
    res.status(500).json({ status: 'error', message: err.message });
  }
};
