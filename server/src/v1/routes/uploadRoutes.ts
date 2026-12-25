import { randomUUID } from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { AppError } from '../../lib/errors';
import { ownsPath } from '../../lib/storage/paths';
import { mealPhotoStorage, PHOTO_TYPES } from '../../lib/storage/supabaseStorage';
import { parse } from '../../lib/validation';

const EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const DOWNLOAD_URL_TTL_SEC = 60 * 60;

const uploadSchema = z.object({
  contentType: z.enum(PHOTO_TYPES as [string, ...string[]]).default('image/jpeg'),
});

const router = Router();
router.use(requireAuth());

// The app PUTs the image straight to uploadUrl (with the same Content-Type), then
// sends `path` to the API as photoPath / imagePath. Paths start with the user's id.
router.post('/meal-photo', async (req, res) => {
  const { contentType } = parse(uploadSchema, req.body);
  const { user } = authContext(req);
  const path = `${user.id}/${new Date().toISOString().slice(0, 10)}/${randomUUID()}.${EXTENSION[contentType]}`;
  res.status(201).json({ data: { uploadUrl: await mealPhotoStorage.createUploadUrl(path), path, contentType } });
});

// A temporary link to show one of the user's own photos.
router.get('/meal-photo-url', async (req, res) => {
  const { path } = parse(z.object({ path: z.string().min(1).max(500) }), req.query);
  if (!ownsPath(authContext(req).user.id, path)) throw new AppError(404, 'NOT_FOUND', 'File not found');
  res.json({
    data: { url: await mealPhotoStorage.createDownloadUrl(path, DOWNLOAD_URL_TTL_SEC), expiresInSec: DOWNLOAD_URL_TTL_SEC },
  });
});


export default router;
