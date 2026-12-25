import { describe, expect, it } from 'vitest';
import { resolveProperties } from '../src/lib/properties';

const row = (key: string, environment: string, value: string, active = true) => ({ key, environment, value, active });

describe('system properties', () => {
  it('uses the defaults when no row applies', () => {
    const p = resolveProperties([], 'production');
    expect(p.AI_TIMEOUT_MS).toBe(20_000);
    expect(p.OTP_TTL_MIN).toBe(10);
    expect(p.SARVAM_MODEL).toBe('sarvam-105b-conversations');
  });

  it('takes the environment’s own row before the one for all', () => {
    const rows = [row('SARVAM_MODEL', 'all', 'model-a'), row('SARVAM_MODEL', 'production', 'model-b')];
    expect(resolveProperties(rows, 'production').SARVAM_MODEL).toBe('model-b');
    expect(resolveProperties(rows, 'staging').SARVAM_MODEL).toBe('model-a');
  });

  it('skips rows that are switched off', () => {
    const rows = [row('AI_DAILY_QUOTA', 'all', '50'), row('AI_DAILY_QUOTA', 'production', '10', false)];
    expect(resolveProperties(rows, 'production').AI_DAILY_QUOTA).toBe(50);
  });

  it('reads numbers and empty values', () => {
    const p = resolveProperties(
      [row('AI_REUSE_TEXT_DAYS', 'all', '7'), row('SMS_OTP_TEMPLATE', 'all', '')],
      'development',
    );
    expect(p.AI_REUSE_TEXT_DAYS).toBe(7);
    expect(p.SMS_OTP_TEMPLATE).toBeUndefined();
  });

  it('ignores a value that is not a valid setting and falls back', () => {
    const rows = [row('AI_DAILY_QUOTA', 'all', '50'), row('AI_DAILY_QUOTA', 'production', 'lots'), row('AI_TIMEOUT_MS', 'all', 'soon')];
    const p = resolveProperties(rows, 'production');
    expect(p.AI_DAILY_QUOTA).toBe(50);
    expect(p.AI_TIMEOUT_MS).toBe(20_000);
  });

  it('refuses an SMS wording without the code in it', () => {
    expect(resolveProperties([row('SMS_OTP_TEMPLATE', 'all', 'Your code is ready')], 'production').SMS_OTP_TEMPLATE).toBeUndefined();
    expect(resolveProperties([row('SMS_OTP_TEMPLATE', 'all', '{code} is your code')], 'production').SMS_OTP_TEMPLATE).toBe('{code} is your code');
  });
});
