import { AppError } from '../errors';
import { logger } from '../logger';
import { supabaseAdmin } from '../supabase';
import { StorageProvider } from './types';

export const MEAL_PHOTO_BUCKET = 'meal-photos';
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

class SupabaseStorage implements StorageProvider {
  private ready: Promise<void> | null = null;

  constructor(private bucket: string) {}

  /** Creates the private bucket the first time it is needed. */
  private ensureBucket() {
    this.ready ??= (async () => {
      const { error } = await supabaseAdmin.storage.createBucket(this.bucket, {
        public: false,
        fileSizeLimit: MAX_PHOTO_BYTES,
        allowedMimeTypes: PHOTO_TYPES,
      });
      if (error && !/already exists/i.test(error.message)) {
        this.ready = null;
        logger.error({ error }, 'Could not create storage bucket');
        throw new AppError(502, 'STORAGE_ERROR', 'File storage is unavailable');
      }
    })();
    return this.ready;
  }

  async createUploadUrl(path: string) {
    await this.ensureBucket();
    const { data, error } = await supabaseAdmin.storage.from(this.bucket).createSignedUploadUrl(path);
    if (error || !data) {
      logger.error({ error }, 'Could not create upload URL');
      throw new AppError(502, 'STORAGE_ERROR', 'File storage is unavailable');
    }
    return data.signedUrl;
  }

  async createDownloadUrl(path: string, expiresInSec: number) {
    const { data, error } = await supabaseAdmin.storage.from(this.bucket).createSignedUrl(path, expiresInSec);
    if (error || !data) throw new AppError(404, 'NOT_FOUND', 'File not found');
    return data.signedUrl;
  }

  async download(path: string) {
    const { data, error } = await supabaseAdmin.storage.from(this.bucket).download(path);
    if (error || !data) throw new AppError(404, 'NOT_FOUND', 'File not found');
    return { data: Buffer.from(await data.arrayBuffer()), contentType: data.type };
  }
}

export const mealPhotoStorage: StorageProvider = new SupabaseStorage(MEAL_PHOTO_BUCKET);
export { PHOTO_TYPES };
