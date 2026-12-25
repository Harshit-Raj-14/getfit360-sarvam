import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { MESSAGE_MAX } from '../../lib/chat';
import { parse } from '../../lib/validation';
import { id, idParams } from '../schemas';
import { listMessages, listThreads, markDelivered, reactToMessage, sendMessage, unreadCount } from '../services/chatService';

// The chat between a dietitian and a client. Either of them calls these; the app asks
// again every few seconds while a conversation is open (there is no socket).

const userParams = z.object({ userId: id });

const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  // The createdAt of the oldest message on screen.
  before: z
    .string()
    .refine(v => !Number.isNaN(Date.parse(v)), 'Not a time')
    .transform(v => new Date(v))
    .optional(),
});

// `replyToId`: the message being answered, shown quoted above this one.
const messageSchema = z.object({ body: z.string().trim().min(1).max(MESSAGE_MAX), replyToId: id.nullish() });

// One emoji. Some are several characters long (a flag, a family), so a few are allowed.
// Taking the reaction off arrives as an empty string, as null, or as nothing at all: the
// app's API client leaves null fields out of what it sends.
const reactionSchema = z.object({
  emoji: z
    .string()
    .trim()
    .max(8)
    .nullish()
    .transform(v => v || null),
});

const router = Router();
router.use(requireAuth());

router.get('/threads', async (req, res) => {
  res.json({ data: await listThreads(authContext(req).user.id) });
});

// What the badge shows.
router.get('/unread', async (req, res) => {
  res.json({ data: await unreadCount(authContext(req).user.id) });
});

// Called by the app when the push for a message arrives, even in the background: the
// sender's one tick becomes two grey ones.
router.post('/delivered', async (req, res) => {
  res.json({ data: await markDelivered(authContext(req).user.id) });
});

router.put('/messages/:id/reaction', async (req, res) => {
  const { id: messageId } = parse(idParams, req.params);
  const { emoji } = parse(reactionSchema, req.body);
  res.json({ data: await reactToMessage(authContext(req).user.id, messageId, emoji) });
});

// One conversation. Kept last so "threads", "unread", "delivered" and "messages" are not read as a user's id.
router.get('/:userId/messages', async (req, res) => {
  const { userId } = parse(userParams, req.params);
  const page = parse(pageQuery, req.query);
  res.json({ data: await listMessages(authContext(req).user.id, userId, page) });
});

router.post('/:userId/messages', async (req, res) => {
  const { userId } = parse(userParams, req.params);
  const { body, replyToId } = parse(messageSchema, req.body);
  res.status(201).json({ data: await sendMessage(authContext(req).user.id, userId, body, { replyToId }) });
});

export default router;
