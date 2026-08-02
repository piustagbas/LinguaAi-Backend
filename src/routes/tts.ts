import express from 'express';
import { protect } from '../middleware/auth';
import { generateTts, generateCartesiaPreview } from '../controllers/ttsController';

const router = express.Router();

router.post('/tts', protect, generateTts);
router.post('/tts/cartesia', protect, generateCartesiaPreview);

export default router;
