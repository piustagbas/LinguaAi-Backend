export type CountryCode = 'US' | 'CA' | 'UK';

export interface VirtualLine {
  id: string;
  country: CountryCode;
  phoneNumber: string;
  city: string;
  /** True when the number comes from a TELNYX_NUMBER_* env override. */
  isReal?: boolean;
  /** userId currently holding this line, or null if free. */
  assignedTo: string | null;
}

export interface BurnerUser {
  id: string;
  name: string;
  activeLineId: string | null;
  trialCredits: number;
  isPremium: boolean;
  createdAt: string;
}

export type ActivityKind = 'sms' | 'call';

export interface ActivityEntry {
  id: string;
  userId: string;
  kind: ActivityKind;
  from: string;
  to: string;
  text?: string;
  status: 'sent' | 'failed';
  simulated: boolean;
  providerId?: string;
  createdAt: string;
}

/** Free internet (app-to-app) message. Never touches the phone network. */
export interface AppMessage {
  id: string;
  fromUserId: string;
  toUserId: string;
  text: string;
  createdAt: string;
}

export interface BurnerDb {
  users: Record<string, BurnerUser>;
  inventory: VirtualLine[];
  activity: ActivityEntry[];
  appMessages: AppMessage[];
}
