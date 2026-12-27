import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import bn from './bn-IN.json';
import gu from './gu-IN.json';
import hi from './hi-IN.json';
import kn from './kn-IN.json';
import ml from './ml-IN.json';
import mr from './mr-IN.json';
import od from './od-IN.json';
import pa from './pa-IN.json';
import ta from './ta-IN.json';
import te from './te-IN.json';

// The app in Indian languages. Screens are written in English; T looks each phrase up here as it
// draws it, so a screen needs no change to be translated. A phrase that is not here stays in
// English. The translations are made ahead of time by Sarvam's Mayura (translate.mjs), so
// choosing a language works at once and offline.

export const LANGUAGES = [
  { code: 'en-IN', name: 'English', english: 'English' },
  { code: 'hi-IN', name: 'हिन्दी', english: 'Hindi' },
  { code: 'bn-IN', name: 'বাংলা', english: 'Bengali' },
  { code: 'gu-IN', name: 'ગુજરાતી', english: 'Gujarati' },
  { code: 'kn-IN', name: 'ಕನ್ನಡ', english: 'Kannada' },
  { code: 'ml-IN', name: 'മലയാളം', english: 'Malayalam' },
  { code: 'mr-IN', name: 'मराठी', english: 'Marathi' },
  { code: 'od-IN', name: 'ଓଡ଼ିଆ', english: 'Odia' },
  { code: 'pa-IN', name: 'ਪੰਜਾਬੀ', english: 'Punjabi' },
  { code: 'ta-IN', name: 'தமிழ்', english: 'Tamil' },
  { code: 'te-IN', name: 'తెలుగు', english: 'Telugu' },
] as const;
export type Language = (typeof LANGUAGES)[number]['code'];

type Words = Record<string, string>;
const WORDS: Record<Language, Words | null> = {
  'en-IN': null, 'hi-IN': hi, 'bn-IN': bn, 'gu-IN': gu, 'kn-IN': kn, 'ml-IN': ml, 'mr-IN': mr, 'od-IN': od, 'pa-IN': pa, 'ta-IN': ta, 'te-IN': te,
};

const NUMBER = /\d+(?:[.,:]\d+)*/g;

function phrase(words: Words, text: string): string | null {
  if (Object.hasOwn(words, text)) return words[text];
  // "Goal 2,000 kcal" is kept as "Goal # kcal", and gets its own numbers back.
  const numbers = text.match(NUMBER);
  const pattern = numbers && text.replace(NUMBER, '#');
  if (!numbers || !pattern || !Object.hasOwn(words, pattern)) return null;
  let next = 0;
  return words[pattern].replace(/#/g, () => numbers[next++] ?? '');
}

/** A text of the app in another language: whole, or each part of "Review · Today". */
export function translate(language: Language, text: string): string {
  const words = WORDS[language];
  if (!words || !/[A-Za-z]/.test(text)) return text;
  const inner = text.trim();
  const found = phrase(words, inner) ?? inner.split(' · ').map(part => phrase(words, part) ?? part).join(' · ');
  return found === inner ? text : text.replace(inner, () => found);
}

const KEY = 'af.language.v1';
let language: Language = 'en-IN';
const listeners = new Set<() => void>();

function apply(next: Language) {
  language = next;
  // So a browser's own translator and screen readers know what they are looking at.
  if (Platform.OS === 'web' && typeof document !== 'undefined') document.documentElement.lang = next;
  listeners.forEach(l => l());
}

AsyncStorage.getItem(KEY)
  .then(saved => {
    const known = LANGUAGES.find(l => l.code === saved);
    if (known) apply(known.code);
  })
  .catch(() => {});

/** The choice stays on this device, like the appearance. */
export function setLanguage(next: Language) {
  apply(next);
  AsyncStorage.setItem(KEY, next).catch(() => {});
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, () => language, () => language);
}

/** For words that are not drawn by T, such as the hint in an empty text box. */
export function useTranslate(): (text: string) => string {
  const current = useLanguage();
  return text => translate(current, text);
}
