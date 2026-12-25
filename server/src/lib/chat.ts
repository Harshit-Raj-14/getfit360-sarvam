// Small rules of the dietitian–client chat that need no database.

import type { ChatAttachment } from '../db/schema';

export const MESSAGE_MAX = 1000;
/** How much of the message being answered travels with the answer. */
export const QUOTE_MAX = 140;
/** How much of a message a push notification shows. */
const PREVIEW_MAX = 120;

/** A message as the database gives it: times as dates, or as text when read inside JSON. */
export type MessageRow = {
  id: string;
  senderId: string;
  body: string;
  reaction: string | null;
  /** The message this one answers, cut short; null when it answers none (or that one is gone). */
  replyTo?: { id: string; senderId: string; body: string } | null;
  attachment?: ChatAttachment | null;
  createdAt: Date | string;
  deliveredAt: Date | string | null;
  readAt: Date | string | null;
};

const iso = (time: Date | string | null) => (time === null ? null : new Date(time).toISOString());

/**
 * A message as one of the two people gets it. The ticks follow from the times: no
 * `deliveredAt` is one tick, `deliveredAt` two grey ticks, `readAt` two blue ones.
 */
export function toChatMessage(row: MessageRow, viewerId: string) {
  return {
    id: row.id,
    senderId: row.senderId,
    isMine: row.senderId === viewerId,
    body: row.body,
    reaction: row.reaction,
    replyTo: row.replyTo ? { id: row.replyTo.id, isMine: row.replyTo.senderId === viewerId, body: row.replyTo.body } : null,
    attachment: row.attachment ?? null,
    createdAt: iso(row.createdAt)!,
    // Read implies delivered, so a message is never shown as read but not delivered.
    deliveredAt: iso(row.deliveredAt ?? row.readAt),
    readAt: iso(row.readAt),
  };
}

export type ChatMessage = ReturnType<typeof toChatMessage>;

/** The start of a message, on one line, for a notification. */
export function messagePreview(body: string, max = PREVIEW_MAX): string {
  const line = body.replace(/\s+/g, ' ').trim();
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}

/** Conversations with the newest activity first; the ones with no message yet after them, by name. */
export function sortThreads<T extends { user: { name: string }; lastMessage: { createdAt: string } | null }>(threads: T[]): T[] {
  return [...threads].sort((a, b) => {
    if (a.lastMessage && b.lastMessage) return b.lastMessage.createdAt.localeCompare(a.lastMessage.createdAt);
    if (a.lastMessage || b.lastMessage) return a.lastMessage ? -1 : 1;
    return a.user.name.localeCompare(b.user.name, undefined, { sensitivity: 'base' });
  });
}
