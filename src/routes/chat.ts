import express from 'express';
import { body } from 'express-validator';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { protect } from '../middleware/auth';
import { getChats, getMessages, sendMessage } from '../controllers/chatController';
import { uploadAndSendVoiceNote } from '../controllers/voiceTranslateController';

const uploadsDir = path.join(__dirname, '../../uploads/voice_notes');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.m4a';
    cb(null, `vn_${Date.now()}_${Math.round(Math.random() * 10000)}${ext}`);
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

router.use(protect);

router.get('/', getChats);
router.get('/:contactNumber', getMessages);

router.post('/send', [
  body('receiverNumber').notEmpty().withMessage('Receiver number is required'),
  body('message').notEmpty().withMessage('Message is required'),
], sendMessage);

router.post('/upload-voice', upload.single('audio'), uploadAndSendVoiceNote);

export default router;
