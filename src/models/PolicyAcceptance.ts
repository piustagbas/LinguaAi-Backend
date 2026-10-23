import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IPolicyAcceptance extends Document {
  userId: Types.ObjectId;
  policiesAccepted: boolean;
  acceptedPolicyIds: string[];
  policyVersion: string;
  appVersion: string;
  acceptedAt: Date;
  dateAccepted: string;
  timeAccepted: string;
  ipAddress?: string;
  userAgent?: string;
  createdAt: Date;
  updatedAt: Date;
}

const policyAcceptanceSchema = new Schema<IPolicyAcceptance>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    policiesAccepted: { type: Boolean, required: true, default: true },
    acceptedPolicyIds: [{ type: String }],
    policyVersion: { type: String, required: true },
    appVersion: { type: String, required: true },
    acceptedAt: { type: Date, required: true, default: Date.now },
    dateAccepted: { type: String, required: true },
    timeAccepted: { type: String, required: true },
    ipAddress: { type: String },
    userAgent: { type: String },
  },
  { timestamps: true },
);

policyAcceptanceSchema.index({ userId: 1, acceptedAt: -1 });

export default mongoose.model<IPolicyAcceptance>('PolicyAcceptance', policyAcceptanceSchema);
