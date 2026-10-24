import mongoose, { Document, Schema } from 'mongoose';

export type CallStatus = 'initiated' | 'ringing' | 'in-progress' | 'completed' | 'failed';

export interface ICall extends Document {
  userId: mongoose.Types.ObjectId;
  callerNumber: string;
  receiverNumber: string;
  status: CallStatus;
  duration: number;
  cost: number;
  sourceLanguage?: string;
  targetLanguage?: string;
  providerCallId?: string;
  startedAt?: Date;
  endedAt?: Date;
  createdAt: Date;
}

const callSchema = new Schema<ICall>({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'User ID is required'],
  },
  callerNumber: {
    type: String,
    required: [true, 'Caller number is required'],
  },
  receiverNumber: {
    type: String,
    required: [true, 'Receiver number is required'],
  },
  status: {
    type: String,
    enum: ['initiated', 'ringing', 'in-progress', 'completed', 'failed'],
    default: 'initiated',
  },
  duration: {
    type: Number,
    default: 0,
  },
  cost: {
    type: Number,
    default: 0,
  },
  sourceLanguage: {
    type: String,
  },
  targetLanguage: {
    type: String,
  },
  providerCallId: {
    type: String,
  },
  startedAt: {
    type: Date,
  },
  endedAt: {
    type: Date,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

callSchema.index({ userId: 1, createdAt: -1 });

export default mongoose.model<ICall>('Call', callSchema);
