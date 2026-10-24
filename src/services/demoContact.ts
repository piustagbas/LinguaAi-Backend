import Message from '../models/Message';
import { translateText } from './translationService';
import { generateTranslatedSpeech } from './textToSpeechService';
import { getIO } from '../sockets';
import { normalizePhone } from './telnyxService';

/**
 * Built-in demo contact so the app can be shown without a second phone or
 * Telnyx. Messages to it skip SMS and credits, and it replies in its own
 * language, translated back into the sender's language.
 *
 * +1 000 area code is unassigned in the NANP, so this can never be a real phone.
 */
export const DEMO_CONTACT_NUMBER = '+10000000001';
export const DEMO_CONTACT_NAME = 'Sofia (Demo)';
const DEMO_DEFAULT_LANGUAGE = 'Spanish';
const REPLY_DELAY_MS = 2500;

const REPLIES = [
  "That's wonderful news! I'm so proud of you.",
  'I miss you too. Can we talk on Sunday?',
  'Thank you for the message! Tell everyone I said hello.',
  'Of course, I understand you perfectly now. This is amazing!',
  'Sounds good. I will see you soon, take care!',
];

export const isDemoContact = (phone?: string): boolean =>
  !!phone && normalizePhone(phone) === DEMO_CONTACT_NUMBER;

/** Replies are filed per user rather than per number so they survive number switches. */
export const demoInboxKey = (user: any): string => `demo-inbox:${user._id}`;

let replyIndex = 0;

async function safeTranslate(text: string, from: string, to: string): Promise<string> {
  if (from === to) return text;
  try {
    return (await translateText(text, from, to)) || text;
  } catch {
    return text;
  }
}

interface DemoReplyOptions {
  user: any;
  /** Language the user writes/speaks in. */
  userLanguage?: string;
  /** Language the user translated into, i.e. the language Sofia speaks. */
  contactLanguage?: string;
  asVoiceNote: boolean;
}

/** Schedules Sofia's reply; never throws into the request that triggered it. */
export function scheduleDemoReply({ user, userLanguage, contactLanguage, asVoiceNote }: DemoReplyOptions): void {
  const userLang = userLanguage || 'English';
  const sofiaLang = contactLanguage && contactLanguage !== userLang ? contactLanguage : DEMO_DEFAULT_LANGUAGE;
  const english = REPLIES[replyIndex++ % REPLIES.length];

  setTimeout(async () => {
    try {
      const original = await safeTranslate(english, 'English', sofiaLang);
      const translated = await safeTranslate(english, 'English', userLang);

      let audioUrl: string | undefined;
      if (asVoiceNote) {
        try {
          audioUrl = await generateTranslatedSpeech(translated, userLang, 'Default', 'preset');
        } catch (err: any) {
          console.warn('Demo reply TTS failed, sending text only:', err.message);
        }
      }

      const reply = await Message.create({
        senderId: undefined,
        senderNumber: DEMO_CONTACT_NUMBER,
        receiverNumber: demoInboxKey(user),
        message: original,
        translatedMessage: translated,
        sourceLanguage: sofiaLang,
        targetLanguage: userLang,
        direction: 'inbound',
        messageType: audioUrl ? 'voice_note' : 'text',
        audioUrl,
      });

      getIO().to(`user:${user._id}`).emit('receive_message', {
        senderNumber: DEMO_CONTACT_NUMBER,
        fromName: DEMO_CONTACT_NAME,
        message: reply,
      });
    } catch (err: any) {
      console.error('Demo contact reply failed:', err.message);
    }
  }, REPLY_DELAY_MS);
}
