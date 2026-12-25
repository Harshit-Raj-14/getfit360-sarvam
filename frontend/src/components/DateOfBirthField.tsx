import React from 'react';
import { ageOn, isValidYmd } from '@/lib/dates';
import { T } from './T';
import { Field } from './ui';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const GAP = ' / ';

/** Day, month and year as typed so far: up to eight digits, DDMMYYYY. */
function withGaps(digits: string): string {
  const day = digits.slice(0, 2);
  const month = digits.slice(2, 4);
  const year = digits.slice(4, 8);
  // The gap appears as soon as a part is complete, so it is clear what comes next.
  return day + (digits.length >= 2 ? GAP : '') + month + (digits.length >= 4 ? GAP : '') + year;
}

/**
 * A lone first digit that cannot begin a two-digit day or month is completed with a zero:
 * typing "5" for the day gives "05" and moves on, as a person would expect.
 */
function complete(digits: string): string {
  if (digits.length === 1 && Number(digits) > 3) return `0${digits}`;
  if (digits.length === 3 && Number(digits[2]) > 1) return `${digits.slice(0, 2)}0${digits[2]}`;
  return digits;
}

interface Props {
  /** The digits typed so far, DDMMYYYY. */
  value: string;
  onChange: (digits: string) => void;
  error?: string | null;
}

/** "YYYY-MM-DD" once all eight digits are in and name a real day; otherwise null. */
export function dateFromDigits(digits: string): string | null {
  if (digits.length !== 8) return null;
  const ymd = `${digits.slice(4, 8)}-${digits.slice(2, 4)}-${digits.slice(0, 2)}`;
  return isValidYmd(ymd) ? ymd : null;
}

/**
 * A date of birth typed in one go: 15 / 03 / 1996. It is one box, so nothing jumps while
 * typing; the slashes are put in as each part is finished.
 */
export function DateOfBirthField({ value, onChange, error }: Props) {
  const shown = withGaps(value);
  const date = dateFromDigits(value);

  function onChangeText(text: string) {
    let digits = text.replace(/\D/g, '').slice(0, 8);
    // Backspace over a slash takes the digit before it, or the slash would come straight back.
    if (text.length < shown.length && digits.length === value.length) digits = digits.slice(0, -1);
    onChange(text.length > shown.length ? complete(digits) : digits);
  }

  return (
    <>
      <Field
        value={shown}
        onChangeText={onChangeText}
        placeholder="DD / MM / YYYY"
        keyboardType="number-pad"
        maxLength={14}
        accessibilityLabel="Date of birth: day, month, year"
        autoComplete="birthdate-full"
        error={error}
      />
      {!error && (
        <T v="small" color="textMuted">
          {date
            ? `${Number(value.slice(0, 2))} ${MONTHS[Number(value.slice(2, 4)) - 1]} ${value.slice(4)} · ${ageOn(date)} years old`
            : 'Day, month, year. For example 15 / 03 / 1996.'}
        </T>
      )}
    </>
  );
}
