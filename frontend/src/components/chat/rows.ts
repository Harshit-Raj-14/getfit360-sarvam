import type { ChatMessage } from '@/api/dietitianTypes';
import { toYmd } from '@/lib/dates';
import { chatDayLabel, clock } from './format';
import { type TickStatus, tickStatusOf } from './Ticks';

// Turns what the server has, and what is still on its way there, into the rows a conversation draws.

/** A message this user wrote on this phone, from the moment they pressed send. */
export interface PendingMessage {
  /** Made on the phone. Stays the row's key after the server gives the message its own id, so the bubble is not drawn afresh. */
  key: string;
  body: string;
  createdAt: string;
  failed: boolean;
  /** The earlier message it answers, if any. */
  replyTo: { id: string; isMine: boolean; body: string } | null;
  /** What the server answered once it was sent. */
  sent: ChatMessage | null;
}

/** One bubble. Every field is a plain value, so a bubble whose values did not change is not drawn again. */
export interface ChatRow {
  rowKey: string;
  /** The server's id; null until the message has been sent. */
  id: string | null;
  body: string;
  mine: boolean;
  /** "9:05 am" */
  time: string;
  /** Ticks, for this user's own messages only. */
  status: TickStatus | null;
  reaction: string | null;
  /** The start of the earlier message this one answers, and whose it was ("You" or their name); null when it answers none. */
  replyBody: string | null;
  replyWho: string | null;
  /** The meal plan sent with the message; null when there is none. */
  planId: string | null;
  planName: string | null;
  /** Set on the first message of a day: the chip drawn above it. */
  dateLabel: string | null;
  /** The message above / below is from the same person on the same day, so they sit close together. */
  joinsAbove: boolean;
  joinsBelow: boolean;
  /** Just written or just arrived: it slides in. */
  fresh: boolean;
}

export interface ChatRows {
  /** Newest first, as an upside-down list wants them. */
  rows: ChatRow[];
  /** When the oldest message shown was sent: older ones are asked for from here. */
  oldestAt: string | null;
  /** The latest message from the other person, to tell when a new one has come in. */
  newestTheirId: string | null;
}

/** A message this recent is shown sliding in. */
const FRESH_MS = 5000;

/** How far along each kind of tick is, to carry "read" back to older messages. */
const RANK: Record<TickStatus, number> = { sending: 0, failed: 0, sent: 1, delivered: 2, read: 3 };

/** Adds messages to a list, replacing the ones already in it. */
export function upsert(list: ChatMessage[], more: ChatMessage[]): ChatMessage[] {
  if (more.length === 0) return list;
  const byId = new Map(list.map(m => [m.id, m]));
  for (const m of more) byId.set(m.id, m);
  return [...byId.values()];
}

/**
 * The server answers with the latest messages only. When new ones push old ones out of that
 * answer, the old ones are kept here so that they do not vanish from the screen.
 */
export function carryOver(previous: ChatMessage[], older: ChatMessage[], next: ChatMessage[]): ChatMessage[] {
  if (previous.length === 0 || next.length === 0) return older;
  const first = next[0].createdAt;
  const still = new Set(next.map(m => m.id));
  return upsert(
    older,
    previous.filter(m => !still.has(m.id) && m.createdAt < first),
  );
}

interface Entry {
  rowKey: string;
  id: string | null;
  body: string;
  mine: boolean;
  createdAt: string;
  status: TickStatus | null;
  reaction: string | null;
  replyTo: { isMine: boolean; body: string } | null;
  plan: { planId: string; name: string } | null;
}

export function buildRows(
  latest: ChatMessage[],
  older: ChatMessage[],
  pending: PendingMessage[],
  /** Reactions picked a moment ago that the server has not confirmed yet, by message id. */
  picked: Record<string, string | null>,
  /** The other person's name, for saying whose message is being answered. */
  theirName: string,
): ChatRows {
  // One of each message: the latest answer wins over an older copy, as its ticks are newer.
  const byId = new Map<string, ChatMessage>();
  for (const p of pending) if (p.sent) byId.set(p.sent.id, p.sent);
  for (const m of older) byId.set(m.id, m);
  for (const m of latest) byId.set(m.id, m);

  const keys = new Map<string, string>();
  for (const p of pending) if (p.sent) keys.set(p.sent.id, p.key);

  const sent = [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));

  // Oldest first while the rows are worked out.
  const entries: Entry[] = sent.map(m => {
    const justPicked: string | null | undefined = picked[m.id];
    return {
      rowKey: keys.get(m.id) ?? m.id,
      id: m.id,
      body: m.body,
      mine: m.isMine,
      createdAt: m.createdAt,
      status: m.isMine ? tickStatusOf(m) : null,
      reaction: justPicked !== undefined ? justPicked : m.reaction,
      replyTo: m.replyTo ?? null,
      plan: m.attachment?.type === 'plan' ? m.attachment : null,
    };
  });
  for (const p of pending) {
    if (p.sent) continue;
    entries.push({ rowKey: p.key, id: null, body: p.body, mine: true, createdAt: p.createdAt, status: p.failed ? 'failed' : 'sending', reaction: null, replyTo: p.replyTo, plan: null });
  }

  // Opening a conversation reads everything in it. So once one of this user's messages is read
  // (or delivered), every older one is too, even those no longer asked about.
  let reached = 0;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (!e.mine || !e.status || !e.id) continue;
    const rank = RANK[e.status];
    if (rank > reached) reached = rank;
    else if (rank < reached) e.status = reached === 3 ? 'read' : 'delivered';
  }

  const now = Date.now();
  const days = entries.map(e => toYmd(new Date(e.createdAt)));
  const rows: ChatRow[] = entries.map((e, i) => {
    const newDay = i === 0 || days[i - 1] !== days[i];
    const next = entries[i + 1];
    return {
      rowKey: e.rowKey,
      id: e.id,
      body: e.body,
      mine: e.mine,
      time: clock(e.createdAt),
      status: e.status,
      reaction: e.reaction,
      replyBody: e.replyTo ? e.replyTo.body.replace(/\s+/g, ' ') : null,
      replyWho: e.replyTo ? (e.replyTo.isMine ? 'You' : theirName) : null,
      planId: e.plan?.planId ?? null,
      planName: e.plan?.name ?? null,
      dateLabel: newDay ? chatDayLabel(days[i]) : null,
      joinsAbove: !newDay && entries[i - 1].mine === e.mine,
      joinsBelow: !!next && next.mine === e.mine && days[i + 1] === days[i],
      // Either side of now, as the phone's clock and the server's are never quite the same.
      fresh: Math.abs(now - new Date(e.createdAt).getTime()) < FRESH_MS,
    };
  });

  let newestTheirId: string | null = null;
  for (let i = entries.length - 1; i >= 0; i--) {
    if (!entries[i].mine) {
      newestTheirId = entries[i].id;
      break;
    }
  }

  return { rows: rows.reverse(), oldestAt: sent.length > 0 ? sent[0].createdAt : null, newestTheirId };
}
