import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { foodPhotos, foods, profiles, users } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { communityImages } from '../../lib/storage/communityImages';

// The team's side of the photos users send in for foods that have none (the user's side is
// contributePhoto in foodService.ts). A photo waits as "pending" and changes nothing in the
// app. Approving it makes it the food's picture; rejecting it deletes the file.

export const PHOTO_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type PhotoStatus = (typeof PHOTO_STATUSES)[number];

/** The photos in one state, newest first, each with the food it is for and who sent it. */
export async function listFoodPhotos(status: PhotoStatus, limit: number, offset: number) {
  const where = eq(foodPhotos.status, status);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: foodPhotos.id,
        status: foodPhotos.status,
        imagePath: foodPhotos.imagePath,
        createdAt: foodPhotos.createdAt,
        foodId: foods.id,
        foodName: foods.name,
        brand: foods.brand,
        barcode: foods.barcode,
        currentImageUrl: foods.imageUrl,
        username: profiles.username,
        email: users.email,
        // How many photos this user has sent in all, so a regular contributor can be told from a first one.
        sentByUser: sql<number>`(select count(*)::int from food_photos mine where mine.user_id = ${foodPhotos.userId})`,
      })
      .from(foodPhotos)
      .innerJoin(foods, eq(foods.id, foodPhotos.foodId))
      .leftJoin(profiles, eq(profiles.id, foodPhotos.userId))
      .leftJoin(users, eq(users.id, foodPhotos.userId))
      .where(where)
      .orderBy(desc(foodPhotos.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: sql<number>`count(*)::int` }).from(foodPhotos).where(where),
  ]);
  return {
    total,
    photos: rows.map(({ imagePath, ...row }) => ({ ...row, imageUrl: imagePath ? communityImages.publicUrl(imagePath) : null })),
  };
}

/**
 * The team's decision on a photo that is waiting. Approved: it becomes the food's picture,
 * and any other photo still waiting for the same food is turned down, since the food now has
 * one. Rejected: the file is deleted and the food is left as it was.
 */
export async function reviewFoodPhoto(photoId: string, approve: boolean) {
  const [photo] = await db.select().from(foodPhotos).where(eq(foodPhotos.id, photoId)).limit(1);
  if (!photo) throw new AppError(404, 'NOT_FOUND', 'Photo not found');
  if (photo.status !== 'pending') throw new AppError(409, 'ALREADY_REVIEWED', `This photo was already ${photo.status}`);

  if (!approve) {
    await db.update(foodPhotos).set({ status: 'rejected' }).where(eq(foodPhotos.id, photoId));
    await communityImages.remove(photo.imagePath);
    return { id: photoId, status: 'rejected' as const, foodId: photo.foodId };
  }

  const others = await db.transaction(async tx => {
    await tx.update(foods).set({ imageUrl: communityImages.publicUrl(photo.imagePath), imageCredit: null }).where(eq(foods.id, photo.foodId));
    await tx.update(foodPhotos).set({ status: 'approved' }).where(eq(foodPhotos.id, photoId));
    return tx
      .update(foodPhotos)
      .set({ status: 'rejected' })
      .where(and(eq(foodPhotos.foodId, photo.foodId), eq(foodPhotos.status, 'pending'), ne(foodPhotos.id, photoId)))
      .returning({ imagePath: foodPhotos.imagePath });
  });
  await Promise.all(others.map(other => communityImages.remove(other.imagePath)));
  return { id: photoId, status: 'approved' as const, foodId: photo.foodId };
}
