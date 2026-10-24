import { Response } from 'express';
import fs from 'fs';
import path from 'path';
import { AuthRequest } from '../middleware/auth';
import { transcribeAudio } from '../services/speechToTextService';
import { translateText } from '../services/translationService';
import { generateTranslatedSpeech, VoiceType } from '../services/textToSpeechService';
import { cloneVoice, generateAndSaveTTS } from '../services/cartesiaService';
import { synthesizeSpeech as fishAudioSynthesize } from '../services/fishAudioClient';
import { estimateProsodyFromSource } from '../services/prosodyService';
import User from '../models/User';
import Message from '../models/Message';
import { getIO } from '../sockets';
import { isDemoContact, scheduleDemoReply } from '../services/demoContact';

const VOICE_NOTES_DIR = path.join(__dirname, '../../uploads/voice_notes');
if (!fs.existsSync(VOICE_NOTES_DIR)) {
  fs.mkdirSync(VOICE_NOTES_DIR, { recursive: true });
}

export const processVoiceNote = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ status: 'error', message: 'No audio file provided.' });
      return;
    }

    const { targetLanguage, sourceLanguage, voiceStyle, voiceType, elevenLabsVoiceId } = req.body;
    if (!targetLanguage || !sourceLanguage) {
      res.status(400).json({
        status: 'error',
        message: 'sourceLanguage and targetLanguage are required.',
      });
      return;
    }

    const audioPath = req.file.path;

    // Step 1: Speech-to-Text
    const transcription = await transcribeAudio(audioPath, sourceLanguage);

    // Step 2: Translation
    const translatedText = await translateText(transcription, sourceLanguage, targetLanguage);

    // Step 3: Text-to-Speech (non-fatal — always return transcription/translation)
    let translatedAudioUrl = '';
    try {
      let customModelPath: string | undefined;
      if (voiceType === 'custom' && req.user?._id) {
        const user = await User.findById(req.user._id).select('customVoiceModelPath');
        customModelPath = user?.customVoiceModelPath || undefined;
      }
      translatedAudioUrl = await generateTranslatedSpeech(
        translatedText,
        targetLanguage,
        voiceStyle,
        (voiceType as VoiceType) || 'preset',
        customModelPath,
        elevenLabsVoiceId,
      );
    } catch (ttsErr: any) {
      console.warn('Preview TTS failed (returning text only):', ttsErr?.message || ttsErr);
    }

    res.status(200).json({
      status: 'success',
      data: {
        transcription,
        translatedText,
        translatedAudioUrl,
        sourceLanguage,
        targetLanguage,
        voiceStyle: voiceStyle || 'Default',
        voiceType: voiceType || 'preset',
      },
    });
  } catch (err: any) {
    console.error('Voice translation error:', err);
    res.status(500).json({ status: 'error', message: err.message });
  }
};

export const uploadAndSendVoiceNote = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ status: 'error', message: 'No audio file provided.' });
      return;
    }

    const {
      target_lang,
      voice_strategy,
      voice_id,
      voice_provider,
      chatId,
      senderId,
      receiverId,
      sourceLanguage,
      voiceDuration,
      transcript,
      translatedText: clientTranslatedText,
      translatedAudioUrl: clientTranslatedAudioUrl,
    } = req.body;

    if (!target_lang) {
      res.status(400).json({ status: 'error', message: 'target_lang is required.' });
      return;
    }

    if (!chatId || !senderId || !receiverId) {
      res.status(400).json({ status: 'error', message: 'chatId, senderId, and receiverId are required.' });
      return;
    }

    const audioPath = req.file.path;
    const provider = (voice_provider as string) || 'cartesia';

    // Step 1: Prefer client-corrected transcript; otherwise STT
    const sourceLang = sourceLanguage || 'English';
    const clientTranscript = typeof transcript === 'string' ? transcript.trim() : '';
    const transcription = clientTranscript || (await transcribeAudio(audioPath, sourceLang));

    // Step 2: Prefer client-previewed translation (matches what user cloned/heard)
    const clientTranslation =
      typeof clientTranslatedText === 'string' ? clientTranslatedText.trim() : '';
    const translatedText =
      clientTranslation || (await translateText(transcription, sourceLang, target_lang));

    // Step 3–4: Prefer already-generated cloned preview audio when provided
    let audioUrl =
      typeof clientTranslatedAudioUrl === 'string' ? clientTranslatedAudioUrl.trim() : '';

    const durationSec =
      voiceDuration != null && Number.isFinite(Number(voiceDuration))
        ? Number(voiceDuration)
        : undefined;
    const prosody = estimateProsodyFromSource(transcription, durationSec);

    if (!audioUrl) {
      try {
        if (provider === 'elevenlabs' && voice_id) {
          audioUrl = await generateTranslatedSpeech(
            translatedText,
            target_lang,
            'Default',
            'preset',
            undefined,
            voice_id,
            prosody,
          );
        } else if (provider === 'fishaudio' && voice_id) {
          audioUrl = await fishAudioSynthesize(translatedText, voice_id);
        } else if (voice_strategy === 'live_clone') {
          try {
            const cloneResult = await cloneVoice(audioPath, target_lang);
            audioUrl = await generateAndSaveTTS(
              translatedText,
              target_lang,
              {
                mode: 'id',
                id: cloneResult.id,
              },
              prosody,
            );
          } catch (liveCloneErr: any) {
            console.warn('Cartesia live_clone unavailable, using ElevenLabs/default TTS:', liveCloneErr.message);
            audioUrl = await generateTranslatedSpeech(
              translatedText,
              target_lang,
              'Default',
              'preset',
              undefined,
              undefined,
              prosody,
            );
          }
        } else {
          const resolvedVoiceId = voice_id || process.env.ELEVENLABS_VOICE_ID || 'default';
          try {
            audioUrl = await generateAndSaveTTS(
              translatedText,
              target_lang,
              {
                mode: 'id',
                id: resolvedVoiceId,
              },
              prosody,
            );
          } catch (cartesiaErr: any) {
            console.error('Cartesia TTS failed, falling back:', cartesiaErr.message);
            audioUrl = await generateTranslatedSpeech(
              translatedText,
              target_lang,
              'Default',
              'preset',
              undefined,
              voice_id,
              prosody,
            );
          }
        }
      } catch (ttsErr: any) {
        console.error('TTS pipeline failed:', ttsErr.message);
        try {
          audioUrl = await generateTranslatedSpeech(
            translatedText,
            target_lang,
            'Default',
            'preset',
            undefined,
            undefined,
            prosody,
          );
        } catch (fallbackErr: any) {
          console.error('Fallback TTS also failed:', fallbackErr.message);
        }
      }
    }

    // Step 5: Save message to MongoDB
    const newMessage = await Message.create({
      senderId,
      receiverNumber: receiverId,
      message: transcription,
      translatedMessage: translatedText,
      sourceLanguage: sourceLang,
      targetLanguage: target_lang,
      messageType: 'voice_note',
      audioUrl,
      voiceDuration: voiceDuration ? parseInt(voiceDuration, 10) : undefined,
    });

    const populatedMessage = await Message.findById(newMessage._id).populate('senderId', 'name email');

    // Step 6: Broadcast via WebSocket to receiver
    try {
      const io = getIO();
      io.to(`number:${receiverId}`).emit('receive_message', {
        from: req.user?.activeNumber || 'unknown',
        fromName: req.user?.name || 'Unknown',
        message: populatedMessage,
        messageType: 'voice_note',
      });
      io.to(`user:${senderId}`).emit('message_sent', {
        status: 'sent',
        message: populatedMessage,
      });
    } catch (socketErr) {
      console.error('Socket broadcast error (non-fatal):', socketErr);
    }

    if (isDemoContact(receiverId) && req.user) {
      scheduleDemoReply({ user: req.user, userLanguage: sourceLang, contactLanguage: target_lang, asVoiceNote: true });
    }

    res.status(201).json({
      status: 'success',
      data: { message: populatedMessage },
    });
  } catch (err: any) {
    console.error('Voice note upload & send error:', err);
    res.status(500).json({ status: 'error', message: err.message });
  }
};
