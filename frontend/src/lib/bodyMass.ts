import type { GoalType, Sex } from '@/api/types';
import type { Region } from './countries';
import { bmiAtZ } from './growthCharts';

// Which goal to suggest at onboarding, from the user's body mass index (BMI), and what
// weight is realistic to aim for. Everything shown to the user as "the calculation" comes
// from here, so the screen and the numbers cannot disagree.
//
// BMI = weight in kg ÷ (height in m)². The healthy band is the World Health Organization's:
// 18.5 to 24.9 for adults in general, and 18.5 to 22.9 for people of Asian descent, whose
// health risks rise at a lower BMI (WHO expert consultation, 2004). The bands are the same
// for men and women.
//
// Under 18 the body is still growing and BMI rises with age, so it is read against the WHO
// growth charts for the same age and sex instead (growthCharts.ts), with the WHO's cut-offs:
// below −2 standard deviations is too thin, up to +1 healthy, above +1 overweight and above
// +2 obese. At 19 these meet the adult 25 and 30. Someone who is overweight but still
// growing is advised to hold their weight and grow into it; only obesity suggests losing,
// and then a twentieth of their weight first rather than a tenth. Without a sex the charts
// cover, nothing is suggested under 18.

const MIN_BMI = 18.5;
const MAX_BMI = 24.9;
const MAX_BMI_ASIAN = 22.9;
/** From here on it is obesity, by the same two scales. */
const OBESE_BMI = 30;
const OBESE_BMI_ASIAN = 25;

const ASIAN_REGIONS: Region[] = ['south_asia', 'east_asia', 'southeast_asia'];
const ADULT_AGE = 18;

/** Losing 5 to 10% of body weight is the first goal doctors set; more is taken in stages. */
const FIRST_STAGE = 0.1;
/** For a teenager, who is still growing: a gentler first stage when losing. */
const FIRST_STAGE_TEEN = 0.05;
/** The WHO's growth-chart cut-offs, in standard deviations from the median. */
const TEEN_UNDER_Z = -2;
const TEEN_OVER_Z = 1;
const TEEN_OBESE_Z = 2;

const half = (kg: number) => Math.round(kg * 2) / 2;
const tenth = (v: number) => Math.round(v * 10) / 10;

export type BmiBand = 'under' | 'healthy' | 'over' | 'obese';

export interface BodyMass {
  bmi: number;
  band: BmiBand;
  /** The healthy BMI band used, and the weights it means at this height. */
  minBmi: number;
  maxBmi: number;
  /** Where obesity starts on the scale used. */
  obeseBmi: number;
  minKg: number;
  maxKg: number;
  /** The lower Asian band was used. */
  asian: boolean;
  /** Under 18. */
  minor: boolean;
  /** Under 18 and read against the growth chart for their age and sex. A minor without one gets no suggestion. */
  growthChart: boolean;
  /** The share of body weight to lose first. */
  firstLoss: number;
  recommended: GoalType;
}

export function bodyMass(input: {
  weightKg: number;
  heightCm: number;
  age: number;
  /** Age in whole months, for the growth charts; worked out from the years when not given. */
  ageMonths?: number;
  sex: Sex | null;
  region: Region | null;
}): BodyMass {
  const m = input.heightCm / 100;
  const bmi = input.weightKg / (m * m);
  const minor = input.age < ADULT_AGE;
  const months = input.ageMonths ?? input.age * 12 + 6;
  const chart = minor
    ? {
        min: bmiAtZ(input.sex, months, TEEN_UNDER_Z),
        max: bmiAtZ(input.sex, months, TEEN_OVER_Z),
        obese: bmiAtZ(input.sex, months, TEEN_OBESE_Z),
      }
    : null;
  const teen = chart && chart.min !== null && chart.max !== null && chart.obese !== null ? { min: chart.min, max: chart.max, obese: chart.obese } : null;
  // The growth charts are the same everywhere; the lower Asian band is for adults.
  const asian = !minor && input.region !== null && ASIAN_REGIONS.includes(input.region);
  const minBmi = teen ? teen.min : MIN_BMI;
  const maxBmi = teen ? teen.max : asian ? MAX_BMI_ASIAN : MAX_BMI;
  const obeseBmi = teen ? teen.obese : asian ? OBESE_BMI_ASIAN : OBESE_BMI;
  const band: BmiBand = bmi < minBmi ? 'under' : bmi <= maxBmi ? 'healthy' : bmi < obeseBmi ? 'over' : 'obese';
  const recommended: GoalType =
    minor && !teen ? 'maintain' : band === 'under' ? 'gain' : band === 'healthy' || (minor && band === 'over') ? 'maintain' : 'lose';
  return {
    bmi: tenth(bmi),
    band,
    minBmi: tenth(minBmi),
    maxBmi: tenth(maxBmi),
    obeseBmi: tenth(obeseBmi),
    // Rounded inwards, so both ends are inside the healthy band.
    minKg: Math.ceil(minBmi * m * m * 2) / 2,
    maxKg: Math.floor(maxBmi * m * m * 2) / 2,
    asian,
    minor,
    growthChart: teen !== null,
    firstLoss: minor ? FIRST_STAGE_TEEN : FIRST_STAGE,
    recommended,
  };
}

/**
 * The weights a target may be for a goal, lowest and highest. A target for losing weight
 * stays below the current weight and inside the healthy band; one for gaining stays above
 * it and short of obesity. Null when there is no sensible target, e.g. losing weight when
 * already under the healthy band.
 */
export function targetLimits(goal: GoalType, weightKg: number, body: BodyMass, heightCm: number): { minKg: number; maxKg: number } | null {
  const m = heightCm / 100;
  if (goal === 'lose') {
    const maxKg = Math.floor((weightKg - 0.5) * 2) / 2;
    return body.minKg <= maxKg ? { minKg: body.minKg, maxKg } : null;
  }
  // Bulking up is gaining too, so its target has the same limits.
  if (goal === 'gain' || goal === 'bulk') {
    const minKg = Math.ceil((weightKg + 0.5) * 2) / 2;
    // Up to the edge of obesity, and always at least a tenth more than now.
    const maxKg = half(Math.max(body.obeseBmi * m * m - 0.5, weightKg * (1 + FIRST_STAGE)));
    return { minKg, maxKg };
  }
  return null;
}

/**
 * A realistic weight to aim for first. Someone a little outside the healthy band aims for
 * its edge; someone far outside aims for a tenth of their weight first (a twentieth when
 * losing under 18), which is what is achievable and already brings most of the health benefit.
 */
export function realisticTarget(goal: GoalType, weightKg: number, body: BodyMass, heightCm: number): number | null {
  const limits = targetLimits(goal, weightKg, body, heightCm);
  if (!limits) return null;
  const clamp = (kg: number) => Math.min(limits.maxKg, Math.max(limits.minKg, half(kg)));
  if (goal === 'lose') {
    // Already in the healthy band: a modest 5%.
    return clamp(body.band === 'healthy' ? weightKg * 0.95 : Math.max(body.maxKg, weightKg * (1 - body.firstLoss)));
  }
  return clamp(body.band === 'under' ? Math.min(body.minKg, weightKg * (1 + FIRST_STAGE)) : weightKg * 1.05);
}

export const BAND_LABEL: Record<BmiBand, string> = {
  under: 'below the healthy range',
  healthy: 'in the healthy range',
  over: 'above the healthy range',
  obese: 'well above the healthy range',
};
