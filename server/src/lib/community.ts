// Small rules of the community feed that need no database.

import { AppError } from './errors';

export type CommunityImageType = 'image/jpeg' | 'image/png' | 'image/webp';

const EXTENSIONS: Record<CommunityImageType, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** The kind of picture the bytes really are, whatever the request claimed; null if not one we accept. */
export function sniffImageType(data: Buffer): CommunityImageType | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.length >= 12 && data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Reads a Base64 picture (with or without a "data:" prefix). These files are public, so only real images pass. */
export function decodeImage(imageBase64: string): { data: Buffer; contentType: CommunityImageType; extension: string } {
  const base64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
  const data = /^[A-Za-z0-9+/]+=*$/.test(base64) ? Buffer.from(base64, 'base64') : Buffer.alloc(0);
  const contentType = sniffImageType(data);
  if (!contentType) throw new AppError(400, 'VALIDATION_ERROR', 'The picture could not be read');
  return { data, contentType, extension: EXTENSIONS[contentType] };
}

/** What other users see of a person: their username, or the first name of an account from before usernames. */
/**
 * How a post can be liked. The heart is the plain like; the others say a little more. A user
 * has one on a post at a time, and all of them count as likes.
 */
export const LIKE = '❤️';
export const REACTIONS = [LIKE, '🔥', '👏', '💪', '😍'] as const;
export type Reaction = (typeof REACTIONS)[number];

export function displayName(username: string | null | undefined, fullName?: string | null): string {
  return username?.trim() || fullName?.trim().split(/\s+/)[0] || 'Someone';
}

// The feed is ordered by (created_at, id), newest first; the cursor is the last post of a page.
export function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.toISOString()}|${id}`).toString('base64url');
}

export function decodeCursor(cursor: string): { createdAt: string; id: string } {
  const [createdAt, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const validDate = !!createdAt && !Number.isNaN(Date.parse(createdAt));
  if (!validDate || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id ?? '')) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid cursor');
  }
  return { createdAt: new Date(createdAt).toISOString(), id };
}
