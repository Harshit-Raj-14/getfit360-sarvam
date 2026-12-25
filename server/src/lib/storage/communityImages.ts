import { AppError } from '../errors';
import { logger } from '../logger';
import { supabaseAdmin } from '../supabase';
import { PHOTO_TYPES } from './supabaseStorage';

export const COMMUNITY_BUCKET = 'community';
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

let ready: Promise<void> | null = null;

/** Creates the public bucket the first time it is needed. */
function ensureBucket() {
  ready ??= (async () => {
    const { error } = await supabaseAdmin.storage.createBucket(COMMUNITY_BUCKET, {
      public: true,
      fileSizeLimit: MAX_IMAGE_BYTES,
      allowedMimeTypes: PHOTO_TYPES,
    });
    if (error && !/already exists/i.test(error.message)) {
      ready = null;
      logger.error({ error }, 'Could not create storage bucket');
      throw new AppError(502, 'STORAGE_ERROR', 'File storage is unavailable');
    }
  })();
  return ready;
}

/** Pictures users posted to the community feed. Anyone with the address can open them. */
export const communityImages = {
  async upload(path: string, data: Buffer, contentType: string) {
    await ensureBucket();
    const { error } = await supabaseAdmin.storage.from(COMMUNITY_BUCKET).upload(path, data, { contentType });
    if (error) {
      logger.error({ error }, 'Could not store community image');
      throw new AppError(502, 'STORAGE_ERROR', 'File storage is unavailable');
    }
  },

  publicUrl(path: string) {
    return supabaseAdmin.storage.from(COMMUNITY_BUCKET).getPublicUrl(path).data.publicUrl;
  },

  /** A file left behind is harmless, so a failure here is logged and not passed on. */
  async remove(path: string) {
    const { error } = await supabaseAdmin.storage.from(COMMUNITY_BUCKET).remove([path]);
    if (error) logger.warn({ error, path }, 'Could not delete community image');
  },
};
