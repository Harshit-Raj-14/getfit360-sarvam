import { SQL, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import type { ChatAttachment } from '../../db/schema';
import { messagePreview, MessageRow, QUOTE_MAX, sortThreads, toChatMessage } from '../../lib/chat';
import { AppError } from '../../lib/errors';
import { notify, toPerson } from './shareService';

// The chat between a dietitian and a client. A conversation is the two people: they can
// write to each other for as long as one of them is the other's client. A message has one
// tick when it is sent, two grey ticks once the other person's app has fetched it
// or its push has reached their phone (delivered_at) and two blue ones once they have opened the conversation (read_at).
//
// The statements here are written out in SQL, with short table names (m: a message,
// dc: a dietitian–client link), because most of them look at both at once.

const MAX_MESSAGES_A_DAY = 300;

const notFound = () => new AppError(404, 'NOT_FOUND', 'You can only write to your dietitian or your clients');

const uuid = (value: string) => sql`${value}::uuid`;

/** Message `m` is between these two people, whichever of them is the dietitian. */
const between = (a: SQL, b: SQL) => sql`((m.dietitian_id = ${a} and m.client_id = ${b}) or (m.dietitian_id = ${b} and m.client_id = ${a}))`;

/** One of the two is the other's client now. */
const linked = (a: SQL, b: SQL) => sql`exists (
  select 1 from dietitian_clients dc
  where dc.status = 'active'
    and ((dc.dietitian_id = ${a} and dc.client_id = ${b}) or (dc.dietitian_id = ${b} and dc.client_id = ${a}))
)`;

/** A message's columns, named as the app names them. Times come out of JSON as ISO text. */
const messageFields = sql`m.id, m.sender_id as "senderId", m.body, m.reaction, m.attachment,
  (
    select json_build_object('id', r.id, 'senderId', r.sender_id, 'body', left(r.body, ${QUOTE_MAX}::int))
    from chat_messages r where r.id = m.reply_to_id
  ) as "replyTo",
  m.created_at as "createdAt", m.delivered_at as "deliveredAt", m.read_at as "readAt"`;

type PersonRow = {
  id: string;
  username: string | null;
  firstName: string | null;
};

/**
 * Every conversation this user has, newest activity first, including the people they have
 * not written to yet. Asking is also what tells the senders their messages have arrived.
 */
export async function listThreads(userId: string) {
  const me = uuid(userId);
  const [rows] = await Promise.all([
    db.execute<PersonRow & { iAmDietitian: boolean; lastMessage: MessageRow | null; unread: number }>(sql`
      select
        p.id::text as id,
        p.username,
        p.first_name as "firstName",
        (dc.dietitian_id = ${me}) as "iAmDietitian",
        (
          select row_to_json(l) from (
            select ${messageFields} from chat_messages m
            where ${between(sql`dc.dietitian_id`, sql`dc.client_id`)}
            order by m.created_at desc
            limit 1
          ) l
        ) as "lastMessage",
        (
          select count(*)::int from chat_messages m
          where ${between(sql`dc.dietitian_id`, sql`dc.client_id`)} and m.sender_id <> ${me} and m.read_at is null
        ) as unread
      from dietitian_clients dc
      inner join profiles p on p.id = (case when dc.dietitian_id = ${me} then dc.client_id else dc.dietitian_id end)
      where dc.status = 'active' and (dc.dietitian_id = ${me} or dc.client_id = ${me})
      order by (dc.dietitian_id = ${me}) desc`),
    // The fallback for a phone no push reached: fetching the list is also an arrival.
    markDelivered(userId),
  ]);

  // Two dietitians who are each other's clients have one conversation, not two.
  const seen = new Set<string>();
  const threads = rows
    .filter(row => !seen.has(row.id) && !!seen.add(row.id))
    .map(row => ({
      user: toPerson(row),
      // What the other person is to this user.
      role: row.iAmDietitian ? ('client' as const) : ('dietitian' as const),
      lastMessage: row.lastMessage ? toChatMessage(row.lastMessage, userId) : null,
      unread: row.unread,
    }));
  return sortThreads(threads);
}

/**
 * Every message sent to this user that has not arrived yet is marked as arrived (two grey
 * ticks for its sender). The app calls this when the push for a message reaches the phone.
 * One statement; answers how many it marked.
 */
export async function markDelivered(userId: string) {
  const me = uuid(userId);
  const marked = await db.execute<{ id: string }>(sql`
    update chat_messages m set delivered_at = now()
    where m.delivered_at is null and m.sender_id <> ${me} and (m.dietitian_id = ${me} or m.client_id = ${me})
    returning m.id`);
  return { delivered: marked.length };
}

/** Messages sent to this user that they have not read, in conversations that are still open. */
export async function unreadCount(userId: string) {
  const me = uuid(userId);
  const [row] = await db.execute<{ unread: number }>(sql`
    select count(*)::int as unread
    from chat_messages m
    where m.read_at is null and m.sender_id <> ${me} and (m.dietitian_id = ${me} or m.client_id = ${me})
      and ${linked(sql`m.dietitian_id`, sql`m.client_id`)}`);
  return { unread: row?.unread ?? 0 };
}

/**
 * A page of the conversation with one person, oldest first: the latest messages, or the
 * ones before `before`. Opening it marks what the other person sent as delivered and read.
 */
export async function listMessages(userId: string, otherId: string, opts: { limit: number; before?: Date }) {
  const me = uuid(userId);
  const other = uuid(otherId);
  // Three statements sent together. The second and third do nothing useful unless the first
  // finds the other person: the update is guarded by the same link, and the page is dropped.
  const [people, , rows] = await Promise.all([
    db.execute<PersonRow>(sql`
      select p.id::text as id, p.username, p.first_name as "firstName"
      from profiles p
      where p.id = ${other} and ${linked(me, other)}`),
    db.execute(sql`
      update chat_messages m set read_at = now(), delivered_at = coalesce(m.delivered_at, now())
      where m.read_at is null and m.sender_id = ${other} and ${between(me, other)} and ${linked(me, other)}`),
    db.execute<{ message: MessageRow }>(sql`
      select row_to_json(x) as message from (
        select ${messageFields} from chat_messages m
        where ${between(me, other)}
          ${opts.before ? sql`and m.created_at < ${opts.before.toISOString()}::timestamptz` : sql``}
        order by m.created_at desc
        limit ${opts.limit + 1}
      ) x`),
  ]);
  if (!people[0]) throw notFound();

  const now = new Date();
  const newestFirst = rows
    .map(r => r.message)
    // The page was read as the other person's messages were being marked: show them as they now are.
    .map(m => (m.senderId === otherId && m.readAt === null ? { ...m, readAt: now, deliveredAt: m.deliveredAt ?? now } : m))
    .map(m => toChatMessage(m, userId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    user: toPerson(people[0]),
    messages: newestFirst.slice(0, opts.limit).reverse(),
    hasMore: newestFirst.length > opts.limit,
  };
}

interface SendOptions {
  /** The earlier message of this conversation being answered. One from any other conversation is ignored. */
  replyToId?: string | null;
  attachment?: ChatAttachment | null;
  /** No notification: the caller sends its own (a plan being sent has one that opens the plan). */
  silent?: boolean;
}

export async function sendMessage(userId: string, otherId: string, body: string, { replyToId = null, attachment = null, silent = false }: SendOptions = {}) {
  const me = uuid(userId);
  const other = uuid(otherId);
  const answered = replyToId
    ? sql`(select r.id from chat_messages r where r.id = ${replyToId}::uuid and ((r.dietitian_id = ${me} and r.client_id = ${other}) or (r.dietitian_id = ${other} and r.client_id = ${me})))`
    : sql`null::uuid`;
  // One statement: the message is saved only if the two are linked and the sender is under
  // the day's limit, and the sender's name comes back with it for the notification.
  const [sent] = await db.execute<PersonRow & { message: MessageRow }>(sql`
    with sent as (
      insert into chat_messages (dietitian_id, client_id, sender_id, body, reply_to_id, attachment)
      select dc.dietitian_id, dc.client_id, ${me}, ${body}::text, ${answered}, ${attachment ? JSON.stringify(attachment) : null}::jsonb
      from dietitian_clients dc
      where dc.status = 'active'
        and ((dc.dietitian_id = ${me} and dc.client_id = ${other}) or (dc.dietitian_id = ${other} and dc.client_id = ${me}))
        and (select count(*) from chat_messages c where c.sender_id = ${me} and c.created_at > now() - interval '1 day') < ${MAX_MESSAGES_A_DAY}::int
      order by (dc.dietitian_id = ${me}) desc
      limit 1
      returning *
    )
    select
      (select row_to_json(x) from (select ${messageFields} from sent m) x) as message,
      p.id::text as id, p.username, p.first_name as "firstName"
    from profiles p
    where p.id = ${me} and exists (select 1 from sent)`);

  if (!sent) {
    // Nothing was saved: find out which of the two reasons it was.
    const [row] = await db.execute<{ linked: boolean }>(sql`select ${linked(me, other)} as linked`);
    if (!row?.linked) throw notFound();
    throw new AppError(429, 'TOO_MANY_MESSAGES', `You can send ${MAX_MESSAGES_A_DAY} messages a day. Try again tomorrow.`);
  }

  if (!silent) {
    await notify(otherId, {
      title: toPerson(sent).name,
      body: messagePreview(sent.message.body),
      data: { type: 'chat', fromUserId: userId, messageId: sent.message.id },
    });
  }
  return toChatMessage(sent.message, userId);
}

/** The receiver of a message puts one emoji on it, changes it, or takes it off with null. */
export async function reactToMessage(userId: string, messageId: string, emoji: string | null) {
  const me = uuid(userId);
  const [changed] = await db.execute<{ message: MessageRow }>(sql`
    with changed as (
      update chat_messages m set reaction = ${emoji}
      where m.id = ${messageId}::uuid and m.sender_id <> ${me} and (m.dietitian_id = ${me} or m.client_id = ${me})
        and ${linked(sql`m.dietitian_id`, sql`m.client_id`)}
      returning *
    )
    select row_to_json(x) as message from (select ${messageFields} from changed m) x`);
  if (changed) return toChatMessage(changed.message, userId);

  const [own] = await db.execute<{ id: string }>(sql`
    select m.id::text as id from chat_messages m
    where m.id = ${messageId}::uuid and m.sender_id = ${me} and ${linked(sql`m.dietitian_id`, sql`m.client_id`)}`);
  if (own) throw new AppError(403, 'NOT_RECEIVER', 'You can only react to messages sent to you');
  throw new AppError(404, 'NOT_FOUND', 'Message not found');
}
