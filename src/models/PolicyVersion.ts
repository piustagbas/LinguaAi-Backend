import mongoose, { Document, Schema, Types } from 'mongoose';

export type LegalPolicyId =
  | 'terms'
  | 'privacy'
  | 'cookies'
  | 'ai-usage'
  | 'voice-cloning'
  | 'aup'
  | 'community'
  | 'dmca';

export interface IPolicyVersion extends Document {
  policyId: LegalPolicyId | string;
  title: string;
  content: string;
  version: string;
  published: boolean;
  forceAccept: boolean;
  publishedAt?: Date;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const policyVersionSchema = new Schema<IPolicyVersion>(
  {
    policyId: { type: String, required: true, index: true },
    title: { type: String, required: true },
    content: { type: String, required: true },
    version: { type: String, required: true },
    published: { type: Boolean, default: false },
    forceAccept: { type: Boolean, default: false },
    publishedAt: { type: Date },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

policyVersionSchema.index({ policyId: 1, version: 1 }, { unique: true });

export default mongoose.model<IPolicyVersion>('PolicyVersion', policyVersionSchema);
