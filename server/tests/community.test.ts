import { describe, expect, it } from 'vitest';
import { decodeCursor, decodeImage, displayName, encodeCursor, sniffImageType } from '../src/lib/community';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    return (err as { code?: string }).code;
  }
};

describe('community pictures', () => {
  it('recognises JPEG, PNG and WebP from their first bytes', () => {
    expect(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe('image/jpeg');
    expect(sniffImageType(Buffer.from(PNG, 'base64'))).toBe('image/png');
    expect(sniffImageType(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]))).toBe('image/webp');
    expect(sniffImageType(Buffer.from('<svg onload="x()"></svg>'))).toBeNull();
    expect(sniffImageType(Buffer.alloc(0))).toBeNull();
  });

  it('reads a picture with or without a data: prefix', () => {
    expect(decodeImage(PNG)).toMatchObject({ contentType: 'image/png', extension: 'png' });
    // The type comes from the bytes, not from what the request says.
    expect(decodeImage(`data:image/jpeg;base64,${PNG}`).contentType).toBe('image/png');
  });

  it('rejects anything that is not a picture', () => {
    expect(code(() => decodeImage('not base64!'))).toBe('VALIDATION_ERROR');
    expect(code(() => decodeImage(Buffer.from('just some text').toString('base64')))).toBe('VALIDATION_ERROR');
  });
});

describe('community author names', () => {
  it('shows the first name only', () => {
    expect(displayName(null, 'Asha Rao')).toBe('Asha');
    expect(displayName('asha_17', 'Asha Rao')).toBe('asha_17');
  });

  it('falls back when there is no name', () => {
    expect(displayName(null, null)).toBe('Someone');
    expect(displayName('  ', '   ')).toBe('Someone');
  });
});

describe('community feed cursor', () => {
  const id = '3f2b8c1e-6a4d-4e7b-9c1a-2d5e8f0a1b3c';

  it('round-trips the last post of a page', () => {
    const createdAt = new Date('2026-10-03T08:15:30.123Z');
    expect(decodeCursor(encodeCursor(createdAt, id))).toEqual({ createdAt: createdAt.toISOString(), id });
  });

  it('rejects a cursor it did not make', () => {
    expect(code(() => decodeCursor('garbage'))).toBe('VALIDATION_ERROR');
    expect(code(() => decodeCursor(Buffer.from(`2026-10-03T08:15:30.123Z|${id} or 1=1`).toString('base64url')))).toBe('VALIDATION_ERROR');
    expect(code(() => decodeCursor(Buffer.from(`yesterday|${id}`).toString('base64url')))).toBe('VALIDATION_ERROR');
  });
});
