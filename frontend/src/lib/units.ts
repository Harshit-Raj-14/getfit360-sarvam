import type { UnitSystem } from '@/api/types';

// The API is metric only; these convert at the edge of the UI.

const KG_PER_LB = 0.45359237;
const CM_PER_IN = 2.54;

const round = (n: number, dp = 1) => {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
};

export const weightUnit = (u: UnitSystem) => (u === 'imperial' ? 'lb' : 'kg');
export const heightUnit = (u: UnitSystem) => (u === 'imperial' ? 'in' : 'cm');

export const kgToDisplay = (kg: number, u: UnitSystem) => round(u === 'imperial' ? kg / KG_PER_LB : kg);
export const displayToKg = (v: number, u: UnitSystem) => round(u === 'imperial' ? v * KG_PER_LB : v, 2);

export const cmToDisplay = (cm: number, u: UnitSystem) => round(u === 'imperial' ? cm / CM_PER_IN : cm);
export const displayToCm = (v: number, u: UnitSystem) => round(u === 'imperial' ? v * CM_PER_IN : v, 2);

export function formatWeight(kg: number, u: UnitSystem): string {
  return `${kgToDisplay(kg, u)} ${weightUnit(u)}`;
}

export function formatHeight(cm: number, u: UnitSystem): string {
  if (u === 'metric') return `${round(cm, 0)} cm`;
  const totalIn = Math.round(cm / CM_PER_IN);
  return `${Math.floor(totalIn / 12)}′ ${totalIn % 12}″`;
}

/** Parses user-typed numbers; accepts a comma as decimal separator. */
export function parseNumber(text: string): number | null {
  const n = Number(text.replace(',', '.').trim());
  return text.trim() !== '' && Number.isFinite(n) ? n : null;
}

export function fmt(n: number | null | undefined, dp = 0): string {
  if (n == null) return '–';
  const v = round(n, dp);
  return v.toLocaleString('en-US', { maximumFractionDigits: dp });
}
