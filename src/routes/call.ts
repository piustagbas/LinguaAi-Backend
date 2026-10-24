import express from 'express';
import { body } from 'express-validator';
import { protect } from '../middleware/auth';
import checkCredits from '../middleware/checkCredits';
import {
  initiateNewCall,
  getCallHistory,
  endActiveCall,
  telnyxVoiceWebhook,
  telnyxSmsWebhook,
} from '../controllers/callController';

const router = express.Router();

router.post('/telnyx-voice', telnyxVoiceWebhook);
router.post('/telnyx-sms', telnyxSmsWebhook);

router.use(protect);

router.get('/', getCallHistory);

router.post('/initiate', checkCredits, [
  body('receiverNumber').notEmpty().withMessage('Receiver number is required'),
  body('sourceLanguage').notEmpty().withMessage('Source language is required'),
  body('targetLanguage').notEmpty().withMessage('Target language is required'),
], initiateNewCall);

router.post('/:callId/end', endActiveCall);

export default router;
