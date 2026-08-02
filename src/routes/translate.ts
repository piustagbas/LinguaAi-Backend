import { Router, Request, Response } from 'express';
import { translateText } from '../services/translationService';

const router = Router();

// POST /api/translate — Translate text for preview (no message saved)
router.post('/', async (req: Request, res: Response) => {
  try {
    const { text, sourceLanguage, targetLanguage } = req.body;

    if (!text || !sourceLanguage || !targetLanguage) {
      res.status(400).json({ status: 'error', message: 'text, sourceLanguage, and targetLanguage are required' });
      return;
    }

    const translatedText = await translateText(text, sourceLanguage, targetLanguage);

    res.json({
      status: 'success',
      data: { translatedText },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message || 'Translation failed' });
  }
});

export default router;
