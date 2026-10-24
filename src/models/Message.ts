import mongoose, { Document, Schema } from 'mongoose';

export interface IMessage extends Document {
  senderId?: mongoose.Types.ObjectId;
  senderNumber?: string;
  receiverNumber: string;
  message: string;
  translatedMessage?: string;
  sourceLanguage?: string;
  targetLanguage?: string;
  messageType: 'text' | 'voice_note';
  audioUrl?: string;
  voiceDuration?: number;
  providerMessageId?: string;
  direction: 'outbound' | 'inbound';
  timestamp: Date;
}

const messageSchema = new Schema<IMessage>({
  senderId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
  },
  senderNumber: {
    type: String,
  },
  receiverNumber: {
    type: String,
    required: [true, 'Receiver number is required'],
  },
  message: {
    type: String,
    required: [true, 'Message content is required'],
  },
  translatedMessage: {
    type: String,
  },
  sourceLanguage: {
    type: String,
  },
  targetLanguage: {
    type: String,
  },
  messageType: {
    type: String,
    enum: ['text', 'voice_note'],
    default: 'text',
  },
  audioUrl: {
    type: String,
  },
  voiceDuration: {
    type: Number,
  },
  providerMessageId: {
    type: String,
  },
  direction: {
    type: String,
    enum: ['outbound', 'inbound'],
    default: 'outbound',
  },
  timestamp: {
    type: Date,
    default: Date.now,
  },
});

messageSchema.index({ senderId: 1, timestamp: -1 });
messageSchema.index({ receiverNumber: 1, timestamp: -1 });
messageSchema.index({ senderNumber: 1, timestamp: -1 });

export default mongoose.model<IMessage>('Message', messageSchema);
