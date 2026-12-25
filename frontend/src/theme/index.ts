import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { Appearance, Platform, type TextStyle, useColorScheme } from 'react-native';

// Single source for colours, spacing and type. Screens never hard-code a hex value.

// One family of neutrals, warm stone, with a single deep green for the brand. The colours that
// tell foods and nutrients apart are muted to about the same strength, so they read as a set
// rather than a rainbow, and none of them competes with the green.

const light = {
  // An almost-white blue page, one flat shade.
  bg: '#F4F7FC',
  // Cards and tiles: plain white, so they stand out on the tinted page.
  surface: '#FFFFFF',
  // Bars and sheets that sit above the page (tab bar, bottom sheets): the page colour.
  elevated: '#F4F7FC',
  surfaceAlt: '#EAF0FA',
  text: '#16202E',
  textMuted: '#5D6B80',
  textFaint: '#94A1B5',
  border: '#D5E1F3',
  brand: '#2563EB',
  brandSoft: '#E8EFFD',
  onBrand: '#FFFFFF',
  danger: '#B4483A',
  dangerSoft: '#F6E6E1',
  track: '#DCE6F6',
  calories: '#2563EB',
  // Teal, so carbs stay apart from the blue calories.
  carbs: '#2E8C8C',
  protein: '#BF6B4A',
  fat: '#BF953B',
  sugar: '#A06A8C',
  // Fasting: a dusky indigo, the colour of the night most of a fast is spent in, apart from every food and goal colour.
  fast: '#5A5C96',
  // Every flame (the streak, calories burned): the red-orange of the day flames, kept bright so it reads as fire.
  fire: '#E2401F',
  fastSoft: '#ECECF3',
  fiber: '#6A8A5B',
  sodium: '#868983',
  // A fair skin tone, for the flexed arm that stands for protein.
  skin: '#E8B88F',
  // Bright enough to stand out on a map.
  route: '#2F78D6',
  // Health ratings, best (A) to worst (E): the solid colour, a tint of it, and text on the solid.
  gradeA: '#2E7A4E',
  gradeB: '#66923A',
  gradeC: '#B9861F',
  gradeD: '#C2662E',
  gradeE: '#B4463A',
  gradeASoft: '#E3EEE6',
  // The meal and snack of the day: the whole card a light teal, with white rows and a white title pill.
  pickFill: '#EAF7F4',
  pickAccent: '#0D9488',
  pickAccentSoft: '#FFFFFF',
  pickInner: '#FFFFFF',
  gradeBSoft: '#EBF1E0',
  gradeCSoft: '#F5EDD9',
  gradeDSoft: '#F5E6DB',
  gradeESoft: '#F5E2DE',
  onGrade: '#FFFFFF',
  scrim: 'rgba(22,23,20,0.5)',
  // The marks on Indian food packs: green for vegetarian, brown for non-vegetarian and egg.
  vegMark: '#1E8E3E',
  nonVegMark: '#7A3E1D',
  nonVegSoft: '#F6EBE3',
};

// Warm charcoal rather than a green-tinted black, and the colours lifted only as much as
// reading on a dark ground needs, so nothing glows.
const dark: Palette = {
  bg: '#121311',
  surface: '#1B1C1A',
  elevated: '#1B1C1A',
  surfaceAlt: '#252623',
  text: '#ECEBE6',
  textMuted: '#A3A49D',
  textFaint: '#71736C',
  border: '#2D2E2A',
  brand: '#7DB896',
  brandSoft: '#1F2E25',
  onBrand: '#0F1A13',
  danger: '#E07F6E',
  dangerSoft: '#3A221D',
  track: '#2A2B27',
  calories: '#7DB896',
  carbs: '#86A8C6',
  protein: '#DC9478',
  fat: '#D8B86C',
  sugar: '#C49AB5',
  fast: '#A2A4D4',
  fire: '#FF6A3D',
  fastSoft: '#25263A',
  fiber: '#9AB689',
  sodium: '#A3A69F',
  skin: '#F2C9A5',
  route: '#5E9CE8',
  gradeA: '#6DBA8B',
  gradeB: '#A2C371',
  gradeC: '#DDB95E',
  gradeD: '#E09865',
  gradeE: '#E07F6E',
  gradeASoft: '#1D3226',
  // Dark mode keeps its earlier look: the picks are plain green-tinted cards (no accent is drawn).
  pickFill: '#1F2E25',
  pickAccent: '#7DB896',
  pickAccentSoft: '#1F2E25',
  pickInner: '#1B1C1A',
  gradeBSoft: '#273220',
  gradeCSoft: '#36301C',
  gradeDSoft: '#38291D',
  gradeESoft: '#3A231E',
  onGrade: '#121311',
  scrim: 'rgba(0,0,0,0.6)',
  vegMark: '#4CBF6B',
  nonVegMark: '#C98457',
  nonVegSoft: '#33241B',
};

export type Palette = typeof light;
export type ColorName = keyof Palette;

/**
 * The app's typeface is Outfit, shipped with the app (app.json, expo-font) with a real file
 * for every weight we use (400 to 800).
 *
 * On Android the files make one family, AppSans, and Android picks the file for each weight.
 * Phone makers' own fonts often lack those weights, so Android fakes bold: it then measures a
 * label narrower than it draws it, and the last word ("GetFit 360" → "GetFit") vanishes. With
 * our own files, measuring and drawing always agree.
 *
 * On iOS and the web each weight is its own face, named after the file: Outfit's files do not
 * all share one family name, so asking for "Outfit" at 600 cannot be trusted to find the
 * SemiBold. The face is named outright instead. The same names are loaded at start (FONTS).
 */
const FACES = {
  400: 'Outfit-Regular',
  500: 'Outfit-Medium',
  600: 'Outfit-SemiBold',
  700: 'Outfit-Bold',
  800: 'Outfit-ExtraBold',
} as const;

/** The font files, under the names T asks for, for expo-font to load when the app starts. */
export const FONTS = {
  [FACES[400]]: require('@expo-google-fonts/outfit/400Regular/Outfit_400Regular.ttf'),
  [FACES[500]]: require('@expo-google-fonts/outfit/500Medium/Outfit_500Medium.ttf'),
  [FACES[600]]: require('@expo-google-fonts/outfit/600SemiBold/Outfit_600SemiBold.ttf'),
  [FACES[700]]: require('@expo-google-fonts/outfit/700Bold/Outfit_700Bold.ttf'),
  [FACES[800]]: require('@expo-google-fonts/outfit/800ExtraBold/Outfit_800ExtraBold.ttf'),
};

/** The nearest weight we ship a file for. */
function shipped(weight: TextStyle['fontWeight']): keyof typeof FACES {
  const n = weight === 'bold' ? 700 : typeof weight === 'number' ? weight : Number(weight) || 400;
  return Math.min(800, Math.max(400, Math.round(n / 100) * 100)) as keyof typeof FACES;
}

/**
 * The font for text of a given weight. Put it after the style that sets the weight. On the
 * web the face already is that weight, so the weight is reset there; left on, the browser
 * would thicken an already bold face.
 */
export function fontFor(weight?: TextStyle['fontWeight']): TextStyle {
  if (Platform.OS === 'android') return { fontFamily: 'AppSans' };
  const fontFamily = FACES[shipped(weight)];
  return Platform.OS === 'web' ? { fontFamily, fontWeight: 'normal' } : { fontFamily };
}

/** For a text box (TextInput), at the regular weight. Text takes T, which picks its own. */
export const font = fontFor('400');

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 10, md: 16, lg: 24, pill: 999 } as const;

// ── Light or dark ──
// The app follows the phone's own setting unless the user picks otherwise under Profile. The choice stays on this device.

export type AppearanceChoice = 'dark' | 'light' | 'system';

const APPEARANCE_KEY = 'af.appearance.v1';
let appearance: AppearanceChoice = 'system';
const listeners = new Set<() => void>();

function apply(next: AppearanceChoice) {
  appearance = next;
  // Also tells the phone's own parts (keyboard, alerts, date pickers) which look to use.
  if (Platform.OS !== 'web') Appearance.setColorScheme(next === 'system' ? 'unspecified' : next);
  listeners.forEach(l => l());
}

apply(appearance);
AsyncStorage.getItem(APPEARANCE_KEY)
  .then(saved => {
    if (saved === 'dark' || saved === 'light' || saved === 'system') apply(saved);
  })
  .catch(() => {});

export function setAppearance(next: AppearanceChoice) {
  apply(next);
  AsyncStorage.setItem(APPEARANCE_KEY, next).catch(() => {});
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** What the user chose: dark, light, or whatever the phone is set to. */
export function useAppearance(): AppearanceChoice {
  return useSyncExternalStore(
    subscribe,
    () => appearance,
    () => appearance,
  );
}

export function useTheme() {
  const choice = useAppearance();
  const phone = useColorScheme();
  const isDark = choice === 'system' ? phone === 'dark' : choice === 'dark';
  return { c: isDark ? dark : light, isDark };
}
