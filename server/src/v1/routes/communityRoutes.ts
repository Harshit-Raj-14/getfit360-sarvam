import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { REACTIONS } from '../../lib/community';
import { parse } from '../../lib/validation';
import { day, id, idParams } from '../schemas';
import {
  addComment,
  createPost,
  deleteComment,
  deletePost,
  listComments,
  listPosts,
  reportPost,
  listLikes,
  setLike,
} from '../services/communityService';

/** About 3 MB of image, the same cap as a photo sent for analysis. */
const MAX_IMAGE_BASE64_CHARS = 4_000_000;

const feedSchema = z.object({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  mine: z
    .enum(['true', 'false'])
    .default('false')
    .transform(v => v === 'true'),
});

const postSchema = z.object({
  kind: z.enum(['meal', 'report', 'run']),
  message: z.string().trim().max(200).optional(),
  // The picture itself (Base64, with or without a "data:" prefix). It is stored and public.
  // A report has none: the server keeps the day's report as data and the app draws it.
  imageBase64: z.string().min(1).max(MAX_IMAGE_BASE64_CHARS).optional(),
  // Accepted for the app's convenience; the stored type is read from the picture itself.
  mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
  // Meal posts: the caller's meal, copied into the post as it is now.
  mealId: id.optional(),
  // Meal posts: the meal's numbers are shown as tiles on the photo. Off, the post shows none.
  showNutrition: z.boolean().default(true),
  // Run posts: the caller's run or walk, copied into the post the same way.
  runId: id.optional(),
  logDate: day.optional(),
});

const reportSchema = z.object({ reason: z.string().trim().max(200).optional() });
const commentSchema = z.object({ body: z.string().trim().min(1).max(300) });
const commentParams = z.object({ id, commentId: id });

const router = Router();
router.use(requireAuth());

router.get('/posts', async (req, res) => {
  const options = parse(feedSchema, req.query);
  res.json({ data: await listPosts(authContext(req).user.id, options) });
});

router.post('/posts', async (req, res) => {
  const input = parse(postSchema, req.body);
  res.status(201).json({ data: await createPost(authContext(req).user.id, input) });
});

router.delete('/posts/:id', async (req, res) => {
  const { id: postId } = parse(idParams, req.params);
  res.json({ data: await deletePost(authContext(req).user.id, postId) });
});

// A like, as one of the reactions; sending another one changes it. No body: the plain heart.
router.put('/posts/:id/like', async (req, res) => {
  const { id: postId } = parse(idParams, req.params);
  const { reaction } = parse(z.object({ reaction: z.enum(REACTIONS).optional() }), req.body ?? {});
  res.json({ data: await setLike(authContext(req).user.id, postId, true, reaction) });
});

// Who liked the post, and how.
router.get('/posts/:id/likes', async (req, res) => {
  const { id: postId } = parse(idParams, req.params);
  res.json({ data: await listLikes(authContext(req).user.id, postId) });
});

router.delete('/posts/:id/like', async (req, res) => {
  const { id: postId } = parse(idParams, req.params);
  res.json({ data: await setLike(authContext(req).user.id, postId, false) });
});

// App stores require a way to flag what other users post.
router.post('/posts/:id/report', async (req, res) => {
  const { id: postId } = parse(idParams, req.params);
  const { reason } = parse(reportSchema, req.body);
  res.json({ data: await reportPost(authContext(req).user.id, postId, reason) });
});

router.get('/posts/:id/comments', async (req, res) => {
  const { id: postId } = parse(idParams, req.params);
  res.json({ data: await listComments(authContext(req).user.id, postId) });
});

// Returns the whole thread with the new comment in it, so the app redraws without a second call.
router.post('/posts/:id/comments', async (req, res) => {
  const { id: postId } = parse(idParams, req.params);
  const { body } = parse(commentSchema, req.body);
  res.status(201).json({ data: await addComment(authContext(req).user.id, postId, body) });
});

router.delete('/posts/:id/comments/:commentId', async (req, res) => {
  const { id: postId, commentId } = parse(commentParams, req.params);
  res.json({ data: await deleteComment(authContext(req).user.id, postId, commentId) });
});

export default router;
