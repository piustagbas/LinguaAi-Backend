import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IVoiceConsent extends Document {
  userId: Types.ObjectId;
  accepted: boolean;
  enabled: boolean;
  withdrawn: boolean;
  policyVersion: string;
  appVersion: string;
  acceptedAt?: Date;
  withdrawnAt?: Date;
  history: Array<{
    action: 'accept' | 'withdraw' | 'enable' | 'disable' | 'delete_data';
    at: Date;
    appVersion?: string;
    policyVersion?: string;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const voiceConsentSchema = new Schema<IVoiceConsent>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    accepted: { type: Boolean, default: false },
    enabled: { type: Boolean, default: false },
    withdrawn: { type: Boolean, default: false },
    policyVersion: { type: String, default: '1.0.0' },
    appVersion: { type: String, default: '1.0.0' },
    acceptedAt: { type: Date },
    withdrawnAt: { type: Date },
    history: [
      {
        action: {
          type: String,
          enum: ['accept', 'withdraw', 'enable', 'disable', 'delete_data'],
          required: true,
        },
        at: { type: Date, default: Date.now },
        appVersion: String,
        policyVersion: String,
      },
    ],
  },
  { timestamps: true },
);

export default mongoose.model<IVoiceConsent>('VoiceConsent', voiceConsentSchema);
