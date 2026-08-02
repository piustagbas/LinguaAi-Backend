import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { protect } from '../middleware/auth';
import { synthesizeHandler, cloneVoiceHandler, cloneUploadedVoiceHandler, cloneFromBase64Handler } from '../controllers/fishAudioController';
import { ALL_VOICES, CELEBRITY_VOICES, getVoiceGender } from '../services/voiceGenderMap';

const uploadsDir = path.join(__dirname, '../../uploads/fishaudio');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.m4a';
    cb(null, `clone_${Date.now()}_${Math.round(Math.random() * 10000)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = /\.(m4a|wav|mp3|aac|caf|ogg|webm)$/i;
    if (allowed.test(path.extname(file.originalname))) {
      cb(null, true);
    } else {
      cb(new Error('Invalid audio file type'));
    }
  },
});

const router = express.Router();

router.post('/fishaudio/synthesize', protect, synthesizeHandler);
router.post('/fishaudio/clone', protect, upload.single('audio'), cloneVoiceHandler);
router.post('/fishaudio/clone-uploaded', protect, cloneUploadedVoiceHandler);
router.post('/fishaudio/clone-base64', protect, cloneFromBase64Handler);

router.get('/fishaudio/voices', protect, (_req, res) => {
  const voices = ALL_VOICES.map((name) => ({
    name,
    gender: getVoiceGender(name),
    category: CELEBRITY_VOICES.includes(name) ? 'celebrity' : 'preset',
  }));
  res.json({ status: 'success', data: voices });
});

// Quick test: verify Fish Audio API key is valid
router.get('/fishaudio/test', protect, async (_req, res) => {
  try {
    const apiRes = await fetch('https://api.fish.audio/v1/tts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.FISH_AUDIO_API_KEY || ''}`,
        'Content-Type': 'application/json',
        'model': 's2.1-pro-free',
      },
      body: JSON.stringify({ text: 'test', format: 'mp3' }),
    });
    const status = apiRes.status;
    const msg = status === 200 ? 'API key valid, TTS works' : await apiRes.text();
    res.json({ status: 'success', data: { apiStatus: status, message: msg } });
  } catch (err: any) {
    res.json({ status: 'error', message: err.message });
  }
});

export default router;
