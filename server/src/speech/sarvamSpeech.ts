import { env } from '../lib/env';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';

// Sarvam AI's speech models: Saaras turns what the user says into words, Bulbul reads the
// coach's answer aloud, or voice cloning does, in a voice the user recorded. None of the
// recordings nor the spoken answer is stored.

const BASE = 'https://api.sarvam.ai';
const TIMEOUT_MS = 20_000;

/** The languages Bulbul speaks, by the code Sarvam gives them. */
export const SPOKEN_LANGUAGES = {
  'hi-IN': 'Hindi',
  'bn-IN': 'Bengali',
  'gu-IN': 'Gujarati',
  'kn-IN': 'Kannada',
  'ml-IN': 'Malayalam',
  'mr-IN': 'Marathi',
  'od-IN': 'Odia',
  'pa-IN': 'Punjabi',
  'ta-IN': 'Tamil',
  'te-IN': 'Telugu',
  'en-IN': 'English',
} as const;
export type SpokenLanguage = keyof typeof SPOKEN_LANGUAGES;
export const spokenLanguageCodes = Object.keys(SPOKEN_LANGUAGES) as [SpokenLanguage, ...SpokenLanguage[]];

/** What phones and browsers record in, and the file ending that goes with it. */
export const AUDIO_TYPES = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/aac': 'aac' } as const;
export type AudioType = keyof typeof AUDIO_TYPES;

async function call(path: string, body: FormData | string): Promise<Record<string, any>> {
  if (!env.SARVAM_API_KEY) throw new AppError(503, 'AI_NOT_CONFIGURED', 'Voice is not set up on this server');
  try {
    const response = await fetch(`${BASE}${path}`, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'api-subscription-key': env.SARVAM_API_KEY, ...(typeof body === 'string' && { 'Content-Type': 'application/json' }) },
      body,
    });
    if (!response.ok) throw new Error(`${response.status}: ${(await response.text()).slice(0, 300)}`);
    return (await response.json()) as Record<string, any>;
  } catch (err) {
    logger.warn({ path, message: err instanceof Error ? err.message : String(err) }, 'Sarvam speech failed');
    throw new AppError(502, 'SPEECH_FAILED', 'Voice is busy right now. Try again in a moment, or type your meal');
  }
}

/** The words in a recording of up to 30 seconds, and the language they were in (null when it could not tell). */
export async function transcribe(audioBase64: string, mediaType: AudioType): Promise<{ text: string; language: string | null }> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(Buffer.from(audioBase64, 'base64'))], { type: mediaType }), `meal.${AUDIO_TYPES[mediaType]}`);
  form.append('model', 'saaras:v4');
  form.append('mode', 'transcribe');
  form.append('language_code', 'unknown');
  const answer = await call('/speech-to-text', form);
  return { text: String(answer.transcript ?? '').trim(), language: answer.language_code ?? null };
}

/** Kept as said: food words the finishing step might otherwise tidy into something else. */
const FOOD_WORDS = ['roti', 'dal', 'idli', 'dosa', 'poha', 'upma', 'paneer', 'chaas', 'GetFit 360'];

/**
 * A spoken message as a person would have typed it: Sarvam Dictate takes out the "umm"s and
 * false starts and adds punctuation. Up to 30 seconds, in the language that was spoken.
 */
export async function dictate(audioBase64: string, mediaType: AudioType): Promise<{ text: string; language: string | null }> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(Buffer.from(audioBase64, 'base64'))], { type: mediaType }), `message.${AUDIO_TYPES[mediaType]}`);
  form.append('vocabulary', JSON.stringify(FOOD_WORDS.map(word => ({ word }))));
  const answer = await call('/v2/dictate', form);
  return { text: String(answer.text ?? '').trim(), language: answer.language_code ?? null };
}

/** A recording of up to 15 seconds of the voice to speak in. It is kept on the user's phone and sent with each request. */
export interface VoiceClip {
  audioBase64: string;
  mediaType: AudioType;
}

/**
 * Reads a text aloud in the voice of a recording, in any language, with the voice cloning of
 * Sarvam's Content Studio. The clip goes with the request, so no voice is saved at Sarvam.
 */
async function speakLike(clip: VoiceClip, text: string, language: SpokenLanguage): Promise<string> {
  const form = new FormData();
  form.append('ref_audio', new Blob([new Uint8Array(Buffer.from(clip.audioBase64, 'base64'))], { type: clip.mediaType }), `voice.${AUDIO_TYPES[clip.mediaType]}`);
  form.append('text', text.slice(0, 1000));
  form.append('language_code', language);
  form.append('output_audio_codec', 'mp3');
  const answer = await call('/voices/clone', form);
  const audio = answer.audio_b64 ?? answer.audio;
  if (typeof audio !== 'string' || !audio) throw new AppError(502, 'SPEECH_FAILED', 'Voice is busy right now. Try again in a moment');
  return audio;
}

/** The coach's answer as sound: in the voice the user recorded, or Bulbul's when there is none or it cannot be used. */
export async function speakCoach(text: string, language: SpokenLanguage, clip?: VoiceClip): Promise<string> {
  if (!clip) return speak(text, language);
  return speakLike(clip, text, language).catch(() => speak(text, language));
}

/** Reads a text aloud. Returns an MP3, in Base64. */
export async function speak(text: string, language: SpokenLanguage): Promise<string> {
  const answer = await call(
    '/text-to-speech',
    JSON.stringify({ text: text.slice(0, 2500), language_code: language, model: 'bulbul:v4-flash', output_audio_codec: 'mp3' }),
  );
  const audio = answer.audios?.[0];
  if (typeof audio !== 'string' || !audio) throw new AppError(502, 'SPEECH_FAILED', 'Voice is busy right now. Try again in a moment');
  return audio;
}
