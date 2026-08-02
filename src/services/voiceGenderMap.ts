export type VoiceGender = 'male' | 'female' | 'neutral';

export interface VoiceInfo {
  name: string;
  gender: VoiceGender;
  category: 'preset' | 'elevenlabs' | 'celebrity' | 'recorded';
}

const PRESET_MALE = ['Onyx', 'Echo', 'Sage', 'Cedar', 'Verse'];
const PRESET_FEMALE = ['Nova', 'Shimmer', 'Coral', 'Ash', 'Ballad', 'Marin'];
const ELEVENLABS_MALE = ['Male', 'Deep Voice'];
const CELEBRITY_MALE = ['Obama', 'Ronaldo', 'Elon Musk', 'Trump', 'Morgan Freeman', 'Joe Rogan', 'David Attenborough'];
const CELEBRITY_FEMALE = ['Taylor Swift'];

export const PRESET_VOICES = [...PRESET_MALE, ...PRESET_FEMALE];
export const ELEVENLABS_PRESET_VOICES = [...ELEVENLABS_MALE];
export const CELEBRITY_VOICES = [...CELEBRITY_MALE, ...CELEBRITY_FEMALE];
export const ALL_VOICES = [...PRESET_VOICES, ...ELEVENLABS_PRESET_VOICES, ...CELEBRITY_VOICES];

const voiceGenderMap: Record<string, VoiceGender> = {};

for (const name of PRESET_MALE) voiceGenderMap[name] = 'male';
for (const name of PRESET_FEMALE) voiceGenderMap[name] = 'female';
for (const name of ELEVENLABS_MALE) voiceGenderMap[name] = 'male';
for (const name of CELEBRITY_MALE) voiceGenderMap[name] = 'male';
for (const name of CELEBRITY_FEMALE) voiceGenderMap[name] = 'female';

export function getVoiceGender(voiceName: string): VoiceGender {
  return voiceGenderMap[voiceName] || 'neutral';
}
