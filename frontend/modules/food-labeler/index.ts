import { requireOptionalNativeModule } from 'expo';

// What is in a picture, worked out on the phone: ML Kit on Android, Apple Vision on iPhone.
// See android/src/main/java/com/getfit360/foodlabeler/FoodLabelerModule.kt and
// ios/FoodLabelerModule.swift.

export interface ImageLabel {
  label: string;
  /** 0 to 1. */
  confidence: number;
}

interface FoodLabeler {
  /** What the picture at a file:// address shows, most likely first. */
  label(uri: string): Promise<ImageLabel[]>;
}

/** Null in a browser and in a build made before this was added (or Expo Go). */
export const foodLabeler = requireOptionalNativeModule<FoodLabeler>('FoodLabeler');

// Labels that mean a plate of food or a drink, from ML Kit's list and Apple's. Matched as
// whole words, without regard to case: Apple writes "baked_goods", ML Kit "Fast food".
const FOOD_WORDS = [
  'food', 'dish', 'cuisine', 'meal', 'lunch', 'breakfast', 'supper', 'dinner', 'brunch', 'snack',
  'fast food', 'junk food', 'baked goods', 'bread', 'cake', 'dessert', 'cookie', 'pastry', 'pizza',
  'sandwich', 'burger', 'hamburger', 'hot dog', 'salad', 'soup', 'curry', 'rice', 'noodle', 'noodles',
  'pasta', 'sushi', 'bento', 'fruit', 'vegetable', 'meat', 'seafood', 'egg', 'cheese', 'dumpling',
  'pancake', 'waffle', 'cereal', 'yogurt', 'ice cream', 'chocolate', 'candy', 'coffee', 'tea',
  'juice', 'smoothie', 'cappuccino', 'latte',
];

/** How sure a label must be to count. */
const MIN_CONFIDENCE = 0.35;

/**
 * How strongly the labels say "a meal or a drink": the best food label's confidence, or 0
 * when there is none. Only a photo scoring above 0 is sent to the AI.
 */
export function foodScore(labels: ImageLabel[]): number {
  let best = 0;
  for (const { label, confidence } of labels) {
    if (confidence < MIN_CONFIDENCE) continue;
    const name = ` ${label.toLowerCase().replace(/_/g, ' ').trim()} `;
    if (FOOD_WORDS.some(w => name.includes(` ${w} `))) best = Math.max(best, confidence);
  }
  return best;
}
