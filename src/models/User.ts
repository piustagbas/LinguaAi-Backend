import mongoose, { Document, Schema } from 'mongoose';
import bcrypt from 'bcryptjs';

export interface IUser extends Document {
  name: string;
  email: string;
  phone?: string;
  password?: string;
  credits: number;
  trialStartDate?: Date;
  trialActive: boolean;
  isPremium: boolean;
  premiumUntil?: Date;
  numbers: string[];
  activeNumber?: string;
  isVerified: boolean;
  otp?: string;
  otpExpires?: Date;
  resetCode?: string;
  resetCodeExpires?: Date;
  preferredLanguages: string[];
  googleId?: string;
  appleId?: string;
  authProvider: 'local' | 'google' | 'apple';
  customVoiceModelPath?: string;
  isAdmin?: boolean;
  policiesAccepted?: boolean;
  policyVersionAccepted?: string;
  policiesAcceptedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
  comparePassword(candidatePassword: string): Promise<boolean>;
}

const userSchema = new Schema<IUser>({
  name: {
    type: String,
    required: [true, 'Name is required'],
    trim: true,
    maxlength: [50, 'Name cannot be more than 50 characters'],
  },
  email: {
    type: String,
    required: [true, 'Email is required'],
    unique: true,
    lowercase: true,
    match: [/^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/, 'Please enter a valid email'],
  },
  phone: {
    type: String,
    unique: true,
    sparse: true,
    match: [/^\+?[1-9]\d{1,14}$/, 'Please enter a valid phone number'],
  },
  password: {
    type: String,
    minlength: [6, 'Password must be at least 6 characters'],
    select: false,
  },
  credits: {
    type: Number,
    default: 1000,
    min: [0, 'Credits cannot be negative'],
  },
  trialStartDate: {
    type: Date,
  },
  trialActive: {
    type: Boolean,
    default: true,
  },
  isPremium: {
    type: Boolean,
    default: false,
  },
  premiumUntil: {
    type: Date,
  },
  numbers: [{
    type: String,
  }],
  activeNumber: {
    type: String,
  },
  isVerified: {
    type: Boolean,
    default: false,
  },
  otp: {
    type: String,
    select: false,
  },
  otpExpires: {
    type: Date,
    select: false,
  },
  resetCode: {
    type: String,
    select: false,
  },
  resetCodeExpires: {
    type: Date,
    select: false,
  },
  preferredLanguages: [{
    type: String,
    default: ['English'],
  }],
  googleId: {
    type: String,
    unique: true,
    sparse: true,
  },
  appleId: {
    type: String,
    unique: true,
    sparse: true,
  },
  authProvider: {
    type: String,
    enum: ['local', 'google', 'apple'],
    default: 'local',
  },
  customVoiceModelPath: {
    type: String,
    default: null,
  },
  isAdmin: {
    type: Boolean,
    default: false,
  },
  policiesAccepted: {
    type: Boolean,
    default: false,
  },
  policyVersionAccepted: {
    type: String,
  },
  policiesAcceptedAt: {
    type: Date,
  },
}, {
  timestamps: true,
});

// Indexes are created via unique:true on email and phone fields above

userSchema.pre('save', async function (this: any, next) {
  if (!this.isModified('password')) return next();
  try {
    const salt = await bcrypt.genSalt(12);
    this.password = await bcrypt.hash(this.password!, salt);
    next();
  } catch (error: any) {
    next(error);
  }
});

userSchema.methods.comparePassword = async function (candidatePassword: string): Promise<boolean> {
  if (!this.password) return false;
  return bcrypt.compare(candidatePassword, this.password);
};

export default mongoose.model<IUser>('User', userSchema);
