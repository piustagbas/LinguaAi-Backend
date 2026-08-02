import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { protect } from '../middleware/auth';
import { transcribeAudioFile } from '../controllers/sttController';

const uploadsDir = path.join(__dirname, '../../uploads/stt');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.m4a';
    cb(null, `stt_${Date.now()}_${Math.round(Math.random() * 10000)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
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

router.post('/stt', protect, upload.single('audio'), transcribeAudioFile);

export default router;
