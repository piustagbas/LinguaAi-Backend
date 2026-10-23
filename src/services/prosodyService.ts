/**
 * Estimate speaking style from the original voice note so translated TTS
 * can match tempo, energy, and mood instead of always sounding calm/slow.
 */

export type ProsodyProfile = {
  /** Cartesia generation_config.speed — 0.6 .. 1.5 */
  speed: number;
  /** Cartesia generation_config.volume — 0.5 .. 2.0 */
  volume: number;
  /** Cartesia emotion token */
  emotion: string;
  /** Estimated words-per-minute of the source note */
  wpm: number;
  /** ElevenLabs-ish expressiveness 0..1 (higher = more varied) */
  expressiveness: number;
};

const EXCITED_RE =
  /\b(wow|amazing|awesome|yes|yeah|yay|excited|great|love|fantastic|incredible|hurry|quick|go|win|congrats|congratulations|om[gm])\b|[!]{1,}|[😂🤣🎉🔥]/iu;
const SAD_RE =
  /\b(sad|sorry|unfortunately|miss|lost|cry|crying|hurt|lonely|depressed|miss you|passed away)\b|[😔😢😭💔]/iu;
const ANGRY_RE =
  /\b(angry|mad|furious|hate|stupid|idiot|ridiculous|annoyed|frustrated|damn|hell|shut up)\b|[😡🤬💢]/iu;
const SCARED_RE =
  /\b(scared|afraid|worried|anxious|panic|urgent|help|emergency|danger)\b|[😨😰😱]/iu;
const CALM_RE =
  /\b(calm|peaceful|relax|gently|softly|quietly|please|thank you|thanks|appreciate)\b/iu;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  // CJK characters roughly count as words
  const cjk = (trimmed.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  const latin = trimmed
    .replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, latin + cjk);
}

function inferEmotion(text: string, wpm: number, expressiveness: number): string {
  if (ANGRY_RE.test(text)) return expressiveness > 0.65 ? 'outraged' : 'angry';
  if (SCARED_RE.test(text)) return expressiveness > 0.65 ? 'panicked' : 'anxious';
  if (SAD_RE.test(text)) return expressiveness > 0.55 ? 'melancholic' : 'sad';
  if (EXCITED_RE.test(text) || (text.match(/!/g) || []).length >= 2) {
    return wpm > 170 ? 'excited' : 'happy';
  }
  if (CALM_RE.test(text)) return 'calm';
  if ((text.match(/\?/g) || []).length >= 2) return 'curious';
  if (wpm >= 180) return 'enthusiastic';
  if (wpm <= 100) return 'calm';
  // Let Sonic lean on transcript subtext with a neutral director cue
  return 'neutral';
}

/**
 * @param transcript Original (or translated) spoken text
 * @param durationSec Length of the original recording in seconds
 */
export function estimateProsodyFromSource(
  transcript: string,
  durationSec?: number | null,
): ProsodyProfile {
  const text = (transcript || '').trim();
  const words = countWords(text);
  const dur =
    durationSec != null && Number.isFinite(durationSec) && durationSec > 0.4
      ? durationSec
      : Math.max(1.2, words / 2.4); // ~144 wpm fallback

  const wpm = (words / dur) * 60;

  // Map WPM → Cartesia speed (0.6–1.5). Conversational ~140–160 → ~1.0
  let speed = 1.0;
  if (wpm < 90) speed = 0.72;
  else if (wpm < 110) speed = 0.82;
  else if (wpm < 130) speed = 0.92;
  else if (wpm < 155) speed = 1.0;
  else if (wpm < 175) speed = 1.12;
  else if (wpm < 200) speed = 1.25;
  else speed = 1.38;
  speed = clamp(speed, 0.6, 1.5);

  const bangs = (text.match(/!/g) || []).length;
  const questions = (text.match(/\?/g) || []).length;
  const capsRatio =
    text.length > 8
      ? (text.replace(/[^A-Za-z]/g, '').replace(/[^A-Z]/g, '').length || 0) /
        Math.max(1, text.replace(/[^A-Za-z]/g, '').length)
      : 0;

  let expressiveness = 0.45;
  expressiveness += Math.min(0.25, bangs * 0.08);
  expressiveness += Math.min(0.1, questions * 0.04);
  expressiveness += capsRatio > 0.35 ? 0.15 : 0;
  if (wpm > 170) expressiveness += 0.12;
  if (wpm < 100) expressiveness -= 0.1;
  expressiveness = clamp(expressiveness, 0.2, 0.95);

  const emotion = inferEmotion(text, wpm, expressiveness);

  // Slightly louder when energetic; softer when calm/sad
  let volume = 1.0;
  if (['excited', 'enthusiastic', 'angry', 'outraged', 'happy'].includes(emotion)) volume = 1.15;
  if (['sad', 'melancholic', 'calm', 'peaceful'].includes(emotion)) volume = 0.9;
  volume = clamp(volume, 0.5, 2.0);

  return {
    speed: Math.round(speed * 100) / 100,
    volume: Math.round(volume * 100) / 100,
    emotion,
    wpm: Math.round(wpm),
    expressiveness: Math.round(expressiveness * 100) / 100,
  };
}
