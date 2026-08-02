import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { protect } from '../middleware/auth';
import { uploadVoice, cloneUploadedVoice, getCartesiaVoices } from '../controllers/voiceController';

const uploadsDir = path.join(__dirname, '../../uploads/voices');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.m4a';
    cb(null, `voice_${Date.now()}_${Math.round(Math.random() * 1000)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = /\.(m4a|wav|mp3|aac|caf|ogg)$/i;
    if (allowed.test(path.extname(file.originalname))) {
      cb(null, true);
    } else {
      cb(new Error('Invalid audio file type'));
    }
  },
});

const router = express.Router();

router.get('/cartesia', protect, getCartesiaVoices);
router.post('/upload', protect, upload.single('audio'), uploadVoice);
router.post('/clone', protect, upload.single('audio'), cloneUploadedVoice);

export default router;
