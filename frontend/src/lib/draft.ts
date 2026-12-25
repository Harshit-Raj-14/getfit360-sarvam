import { useSyncExternalStore } from 'react';
import type { InputMethod, Meal, MealItem, MealType } from '@/api/types';
import { mealTypeForNow, today } from './dates';

/**
 * The meal being built or edited. Every input method (typing, voice, camera,
 * search, plan) ends by filling this draft, which the review screen then saves.
 */
export interface Draft {
  /** Set when editing an already logged meal. */
  editId: string | null;
  mealType: MealType;
  logDate: string;
  inputMethod: InputMethod;
  aiAnalysisId: string | null;
  /** The language a spoken meal was in (hi-IN, ta-IN, ...), for the coach to answer in. */
  spokenLanguage: string | null;
  /** A photo taken or chosen for this meal, on the device. Kept there once the meal is saved. */
  photoUri: string | null;
  /** Whether the meal being edited is one of the user's favourites. */
  isFavorite: boolean;
  /** Also post this meal's photo to the community when it is saved. Off unless the user asks. */
  shareToCommunity: boolean;
  items: MealItem[];
  /** Dishes read from a photo of a menu, waiting for the user to pick what they had. */
  choices: MealItem[];
  /** One of the planned items this meal is being built from, so the plan's meal counts as eaten once it is saved. */
  mealPlanItemId: string | null;
  /** When the meal was eaten, when that is not now (one found in a photo taken earlier). */
  loggedAt: string | null;
}

let draft: Draft = fresh();
const listeners = new Set<() => void>();

function fresh(overrides: Partial<Draft> = {}): Draft {
  return {
    editId: null,
    mealType: mealTypeForNow(),
    logDate: today(),
    inputMethod: 'manual',
    aiAnalysisId: null,
    spokenLanguage: null,
    photoUri: null,
    isFavorite: false,
    shareToCommunity: false,
    items: [],
    choices: [],
    mealPlanItemId: null,
    loggedAt: null,
    ...overrides,
  };
}

function set(next: Draft) {
  draft = next;
  listeners.forEach(l => l());
}

export const draftStore = {
  get: () => draft,
  start: (overrides: Partial<Draft> = {}) => set(fresh(overrides)),
  edit: (meal: Meal) =>
    set({
      editId: meal.id,
      mealType: meal.mealType,
      logDate: meal.logDate,
      inputMethod: meal.inputMethod,
      aiAnalysisId: null,
      spokenLanguage: null,
      photoUri: null,
      isFavorite: meal.isFavorite ?? false,
      shareToCommunity: false,
      items: meal.items,
      choices: [],
      mealPlanItemId: null,
      loggedAt: null,
    }),
  patch: (changes: Partial<Draft>) => set({ ...draft, ...changes }),
  addItem: (item: MealItem) => set({ ...draft, items: [...draft.items, item] }),
  setItem: (index: number, item: MealItem) =>
    set({
      ...draft,
      // A food renamed by the user (a chicken roll that was a paneer roll) is no longer what the AI or the pack said of it.
      items: draft.items.map((it, i) => (i !== index ? it : item.name === it.name ? item : { ...item, dietType: null, dietConfidence: null, allergens: null, concerns: null })),
    }),
  removeItem: (index: number) => set({ ...draft, items: draft.items.filter((_, i) => i !== index) }),
};

export function useDraft(): Draft {
  return useSyncExternalStore(
    cb => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => draft,
    () => draft,
  );
}

/** Where a food picked on the search screen goes: the meal draft by default, or a custom receiver. */
let pickReceiver: ((item: MealItem) => void) | null = null;
export const foodPicker = {
  setReceiver: (fn: ((item: MealItem) => void) | null) => {
    pickReceiver = fn;
  },
  pick: (item: MealItem) => (pickReceiver ?? draftStore.addItem)(item),
  /** True when a picked food goes into the meal being logged, not into a plan being built. */
  forMeal: () => pickReceiver === null,
};
