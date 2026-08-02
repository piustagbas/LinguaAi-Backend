import mongoose, { Document, Schema } from 'mongoose';

export type TransactionType = 'credit_purchase' | 'premium_purchase' | 'call_deduction' | 'message_deduction' | 'translation_deduction' | 'ad_reward' | 'stripe' | 'crypto';

export type TransactionStatus = 'pending' | 'completed' | 'failed';

export interface ITransaction extends Document {
  userId: mongoose.Types.ObjectId;
  type: TransactionType;
  amount: number;
  creditsBefore?: number;
  creditsAfter?: number;
  status: TransactionStatus;
  description?: string;
  paymentMethod?: string;
  paymentId?: string;
  createdAt: Date;
}

const transactionSchema = new Schema<ITransaction>({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'User ID is required'],
  },
  type: {
    type: String,
    enum: ['credit_purchase', 'premium_purchase', 'call_deduction', 'message_deduction', 'translation_deduction', 'ad_reward', 'stripe', 'crypto'],
    required: [true, 'Transaction type is required'],
  },
  amount: {
    type: Number,
    required: [true, 'Amount is required'],
  },
  creditsBefore: {
    type: Number,
  },
  creditsAfter: {
    type: Number,
  },
  status: {
    type: String,
    enum: ['pending', 'completed', 'failed'],
    default: 'completed',
  },
  description: {
    type: String,
  },
  paymentMethod: {
    type: String,
  },
  paymentId: {
    type: String,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

transactionSchema.index({ userId: 1, createdAt: -1 });

export default mongoose.model<ITransaction>('Transaction', transactionSchema);
