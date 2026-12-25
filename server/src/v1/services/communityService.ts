import { randomUUID } from 'crypto';
import { and, asc, count, desc, eq, gte, isNotNull, isNull, or, SQL, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import {
  CommunityMealSnapshot,
  CommunityRunSnapshot,
  communityPostComments,
  communityPostLikes,
  communityPostReports,
  communityPosts,
  exerciseLogs,
  mealLogItems,
  mealLogs,
  profiles,
  runs,
} from '../../db/schema';
import { decodeCursor, decodeImage, displayName, encodeCursor, LIKE, type Reaction } from '../../lib/community';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { renderReportFile } from '../../lib/reportFiles';
import type { ReportSnapshot } from '../../lib/reportSnapshot';
import { runKindOf } from '../../lib/runKinds';
import { communityImages } from '../../lib/storage/communityImages';
import { sumTotals } from '../../lib/totals';
import { buildReportSnapshot } from './reportService';

export interface PostInput {
  kind: 'meal' | 'report' | 'run';
  message?: string;
  imageBase64?: string;
  mealId?: string;
  showNutrition?: boolean;
  runId?: string;
  logDate?: string;
}

export interface FeedOptions {
  cursor?: string;
  limit: number;
  mine: boolean;
}

// Every post carries a picture, so this is also how many pictures one person can upload in a day.
const MAX_POSTS_A_DAY = 10;
const MAX_COMMENTS_A_DAY = 100;
/** A post's comments come in one go; a thread longer than this shows its latest. */
const MAX_COMMENTS_SHOWN = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface PostReaction {
  emoji: string;
  count: number;
  /** This is the one this user left. */
  mine: boolean;
}

/** A post's likes by reaction, most first, as one JSON value: how many hearts, how many fires... */
const reactionsOf = (userId: string, postId: SQL) => sql<PostReaction[]>`coalesce((
  select json_agg(json_build_object('emoji', r.reaction, 'count', r.n, 'mine', r.mine) order by r.n desc, r.reaction)
  from (
    select l.reaction, count(*)::int as n, bool_or(l.user_id = ${userId}::uuid) as mine
    from community_post_likes l
    where l.post_id = ${postId}
    group by l.reaction
  ) r), '[]'::json)`;

/** Posts with their author and likes, newest first. */
function selectPosts(userId: string, where: SQL | undefined, limit: number) {
  return db
    .select({
      id: communityPosts.id,
      kind: communityPosts.kind,
      message: communityPosts.message,
      imagePath: communityPosts.imagePath,
      meal: communityPosts.meal,
      run: communityPosts.run,
      report: communityPosts.report,
      logDate: communityPosts.logDate,
      createdAt: communityPosts.createdAt,
      authorId: communityPosts.userId,
      authorName: profiles.firstName,
      authorUsername: profiles.username,
      likeCount: sql<number>`(select count(*)::int from ${communityPostLikes} where ${communityPostLikes.postId} = ${communityPosts.id})`,
      likedByMe: sql<boolean>`exists (select 1 from ${communityPostLikes} where ${communityPostLikes.postId} = ${communityPosts.id} and ${communityPostLikes.userId} = ${userId})`,
      myReaction: sql<string | null>`(select l.reaction from community_post_likes l where l.post_id = ${communityPosts.id} and l.user_id = ${userId}::uuid)`,
      reactions: reactionsOf(userId, sql`${communityPosts.id}`),
      commentCount: sql<number>`(select count(*)::int from ${communityPostComments} where ${communityPostComments.postId} = ${communityPosts.id})`,
      // The newest comment, shown under the post so the conversation is seen without opening it.
      latestComment: sql<{ name: string | null; username: string | null; body: string } | null>`(
        select json_build_object('name', p.first_name, 'username', p.username, 'body', c.body)
        from community_post_comments c join profiles p on p.id = c.user_id and p.status = 'active'
        where c.post_id = ${communityPosts.id}
        order by c.created_at desc, c.id desc limit 1)`,
    })
    .from(communityPosts)
    .innerJoin(profiles, eq(profiles.id, communityPosts.userId))
    .where(where)
    .orderBy(desc(communityPosts.createdAt), desc(communityPosts.id))
    .limit(limit);
}

type PostRow = Awaited<ReturnType<typeof selectPosts>>[number];

function toPost(userId: string, row: PostRow) {
  return {
    id: row.id,
    kind: row.kind,
    message: row.message,
    imageUrl: row.imagePath ? communityImages.publicUrl(row.imagePath) : null,
    author: { id: row.authorId, name: displayName(row.authorUsername, row.authorName) },
    meal: row.meal,
    run: row.run,
    report: row.report,
    logDate: row.logDate,
    likeCount: row.likeCount,
    likedByMe: row.likedByMe,
    myReaction: row.myReaction,
    reactions: row.reactions ?? [],
    commentCount: row.commentCount,
    latestComment: row.latestComment ? { name: displayName(row.latestComment.username, row.latestComment.name), body: row.latestComment.body } : null,
    isMine: row.authorId === userId,
    createdAt: row.createdAt,
  };
}

export async function listPosts(userId: string, { cursor, limit, mine }: FeedOptions) {
  const after = cursor ? decodeCursor(cursor) : null;
  const rows = await selectPosts(
    userId,
    and(
      eq(profiles.status, 'active'),
      sql`not exists (select 1 from ${communityPostReports} where ${communityPostReports.postId} = ${communityPosts.id} and ${communityPostReports.userId} = ${userId})`,
      mine ? eq(communityPosts.userId, userId) : undefined,
      after ? sql`(${communityPosts.createdAt}, ${communityPosts.id}) < (${after.createdAt}::timestamptz, ${after.id}::uuid)` : undefined,
    ),
    limit + 1,
  );
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    posts: page.map(row => toPost(userId, row)),
    nextCursor: rows.length > limit && last ? encodeCursor(last.createdAt, last.id) : null,
  };
}

/** The meal as it is now: its type, totals and what was in it, and whether the numbers go on the photo. */
async function mealSnapshot(userId: string, mealId: string, showNutrition: boolean): Promise<CommunityMealSnapshot> {
  const [meal] = await db
    .select({ mealType: mealLogs.mealType })
    .from(mealLogs)
    .where(and(eq(mealLogs.id, mealId), eq(mealLogs.userId, userId)))
    .limit(1);
  if (!meal) throw new AppError(404, 'NOT_FOUND', 'Meal not found');
  const items = await db
    .select({
      name: mealLogItems.name,
      caloriesKcal: mealLogItems.caloriesKcal,
      proteinG: mealLogItems.proteinG,
      carbsG: mealLogItems.carbsG,
      fatG: mealLogItems.fatG,
      fiberG: mealLogItems.fiberG,
    })
    .from(mealLogItems)
    .where(and(eq(mealLogItems.mealLogId, mealId), eq(mealLogItems.userId, userId)))
    .orderBy(asc(mealLogItems.sortOrder), asc(mealLogItems.createdAt));
  const { caloriesKcal, proteinG, carbsG, fatG, fiberG } = sumTotals(items);
  return { mealType: meal.mealType, caloriesKcal, proteinG, carbsG, fatG, fiberG, items: items.map(i => i.name), showNutrition };
}

/** The run or walk as it is now, and the day it was on. */
async function runSnapshot(userId: string, runId: string): Promise<{ run: CommunityRunSnapshot; logDate: string }> {
  const [run] = await db
    .select({
      title: runs.title,
      distanceM: runs.distanceM,
      durationS: runs.durationS,
      caloriesKcal: runs.caloriesKcal,
      logDate: runs.logDate,
      activity: exerciseLogs.activity,
    })
    .from(runs)
    .innerJoin(exerciseLogs, eq(exerciseLogs.id, runs.exerciseLogId))
    .where(and(eq(runs.id, runId), eq(runs.userId, userId)))
    .limit(1);
  if (!run) throw new AppError(404, 'NOT_FOUND', 'Run not found');
  const { logDate, activity, ...rest } = run;
  return { run: { kind: runKindOf(activity), ...rest }, logDate };
}

/**
 * The report as the picture that goes in the feed. If it cannot be drawn the post still goes
 * up, with its data alone, and the app draws the card from that as it used to.
 */
async function reportPicture(report: ReportSnapshot): Promise<{ data: Buffer; contentType: string; extension: string } | null> {
  try {
    const file = await renderReportFile(report, 'image');
    return { data: file.data, contentType: file.contentType, extension: 'png' };
  } catch (err) {
    logger.error({ err }, 'A shared report could not be drawn as a picture');
    return null;
  }
}

export async function createPost(userId: string, input: PostInput) {
  const [recent] = await db
    .select({ posts: count() })
    .from(communityPosts)
    .where(and(eq(communityPosts.userId, userId), gte(communityPosts.createdAt, new Date(Date.now() - DAY_MS))));
  if ((recent?.posts ?? 0) >= MAX_POSTS_A_DAY) {
    throw new AppError(429, 'TOO_MANY_POSTS', `You can share ${MAX_POSTS_A_DAY} photos a day. Try again tomorrow.`);
  }

  // A report brings no picture of its own: it is drawn here, once, from the day as it stands,
  // and posted as a picture like any other. The day's data is kept with it as well.
  const report = input.kind === 'report' ? await buildReportSnapshot(userId, input.logDate) : null;
  if (report && report.meals.length === 0) throw new AppError(400, 'VALIDATION_ERROR', 'There is nothing logged on that day to share');
  if (!report && !input.imageBase64) throw new AppError(400, 'VALIDATION_ERROR', 'A picture is needed for this post');
  const image = report ? await reportPicture(report) : input.imageBase64 ? decodeImage(input.imageBase64) : null;
  const meal = input.kind === 'meal' && input.mealId ? await mealSnapshot(userId, input.mealId, input.showNutrition ?? true) : null;
  const run = input.kind === 'run' && input.runId ? await runSnapshot(userId, input.runId) : null;

  const id = randomUUID();
  const imagePath = image ? `${userId}/${id}.${image.extension}` : null;
  if (image && imagePath) await communityImages.upload(imagePath, image.data, image.contentType);
  try {
    await db.insert(communityPosts).values({
      id,
      userId,
      kind: input.kind,
      message: input.message || null,
      imagePath,
      meal,
      run: run?.run ?? null,
      report,
      logDate: report?.date ?? input.logDate ?? run?.logDate ?? null,
    });
  } catch (err) {
    if (imagePath) await communityImages.remove(imagePath);
    throw err;
  }
  const [row] = await selectPosts(userId, eq(communityPosts.id, id), 1);
  return toPost(userId, row!);
}

export async function deletePost(userId: string, postId: string) {
  const [deleted] = await db
    .delete(communityPosts)
    .where(and(eq(communityPosts.id, postId), eq(communityPosts.userId, userId)))
    .returning({ id: communityPosts.id, imagePath: communityPosts.imagePath });
  if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Post not found');
  if (deleted.imagePath) await communityImages.remove(deleted.imagePath);
  return { id: deleted.id };
}

async function postAuthor(postId: string) {
  const [post] = await db.select({ userId: communityPosts.userId }).from(communityPosts).where(eq(communityPosts.id, postId)).limit(1);
  if (!post) throw new AppError(404, 'NOT_FOUND', 'Post not found');
  return post.userId;
}

/** Liking twice, or taking back a like that is not there, changes nothing. */
/**
 * Likes a post with one of the reactions, changes the reaction of a like already there, or
 * takes the like back. Every reaction counts as a like.
 */
export async function setLike(userId: string, postId: string, liked: boolean, reaction: Reaction = LIKE) {
  if (liked) {
    // Written only when the post is there, so a post that is gone needs no look-up of its own.
    await db.execute(sql`
      insert into ${communityPostLikes} (post_id, user_id, reaction)
      select p.id, ${userId}::uuid, ${reaction} from ${communityPosts} p where p.id = ${postId}::uuid
      on conflict (post_id, user_id) do update set reaction = excluded.reaction`);
  } else {
    await db.delete(communityPostLikes).where(and(eq(communityPostLikes.postId, postId), eq(communityPostLikes.userId, userId)));
  }
  // One statement says whether the post is there and how it is liked now.
  const [after] = await db.execute<{ found: boolean; like_count: number; reactions: PostReaction[] }>(sql`
    select
      exists (select 1 from ${communityPosts} p where p.id = ${postId}::uuid) as found,
      (select count(*)::int from ${communityPostLikes} l where l.post_id = ${postId}::uuid) as like_count,
      ${reactionsOf(userId, sql`${postId}::uuid`)} as reactions`);
  if (!after.found) throw new AppError(404, 'NOT_FOUND', 'Post not found');
  return { likeCount: after.like_count, likedByMe: liked, myReaction: liked ? reaction : null, reactions: after.reactions ?? [] };
}

const MAX_LIKES_SHOWN = 300;

/** Who liked a post and with which reaction, newest first: what opens when the like count is tapped. */
export async function listLikes(userId: string, postId: string) {
  if (!(await postAuthor(postId))) throw new AppError(404, 'NOT_FOUND', 'Post not found');
  const rows = await db
    .select({
      id: profiles.id,
      name: profiles.firstName,
      username: profiles.username,
      reaction: communityPostLikes.reaction,
    })
    .from(communityPostLikes)
    .innerJoin(profiles, and(eq(profiles.id, communityPostLikes.userId), eq(profiles.status, 'active')))
    .where(eq(communityPostLikes.postId, postId))
    .orderBy(desc(communityPostLikes.createdAt))
    .limit(MAX_LIKES_SHOWN);
  return {
    likes: rows.map(row => ({ user: { id: row.id, name: displayName(row.username, row.name) }, reaction: row.reaction, isMe: row.id === userId })),
  };
}

/** Flags a post and hides it from the user who flagged it. */
export async function reportPost(userId: string, postId: string, reason?: string) {
  if ((await postAuthor(postId)) === userId) {
    throw new AppError(400, 'OWN_POST', 'You cannot report your own post. Delete it instead.');
  }
  await db.insert(communityPostReports).values({ postId, userId, reason: reason || null }).onConflictDoNothing();
  return { id: postId };
}

// ── comments ──

async function commentCount(postId: string) {
  const [row] = await db.select({ comments: count() }).from(communityPostComments).where(eq(communityPostComments.postId, postId));
  return row?.comments ?? 0;
}

/** A post's comments, oldest first, each with its author's first name. */
export async function listComments(userId: string, postId: string) {
  // One statement: the post with each of its comments, or the post alone when it has none.
  // A comment by someone whose account is not active comes back without its author and is left out.
  const read = await db
    .select({
      postOwner: communityPosts.userId,
      id: communityPostComments.id,
      body: communityPostComments.body,
      createdAt: communityPostComments.createdAt,
      authorId: profiles.id,
      authorName: profiles.firstName,
      authorUsername: profiles.username,
    })
    .from(communityPosts)
    .leftJoin(communityPostComments, eq(communityPostComments.postId, communityPosts.id))
    .leftJoin(profiles, and(eq(profiles.id, communityPostComments.userId), eq(profiles.status, 'active')))
    .where(and(eq(communityPosts.id, postId), or(isNull(communityPostComments.id), isNotNull(profiles.id))))
    .orderBy(desc(communityPostComments.createdAt), desc(communityPostComments.id))
    .limit(MAX_COMMENTS_SHOWN);
  // Nothing at all: no such post, or every comment under it is hidden.
  const postOwner = read[0]?.postOwner ?? (await postAuthor(postId));
  const rows = read.flatMap(r => (r.id && r.body !== null && r.createdAt && r.authorId ? [{ ...r, id: r.id, body: r.body, createdAt: r.createdAt, authorId: r.authorId }] : []));
  return {
    comments: rows.reverse().map(row => ({
      id: row.id,
      body: row.body,
      author: { id: row.authorId, name: displayName(row.authorUsername, row.authorName) },
      isMine: row.authorId === userId,
      // The post's owner can also remove what others wrote under it.
      canDelete: row.authorId === userId || postOwner === userId,
      createdAt: row.createdAt,
    })),
  };
}

export async function addComment(userId: string, postId: string, body: string) {
  // One statement says whether the post is there and how much this user has written today.
  const since = new Date(Date.now() - DAY_MS).toISOString();
  const [before] = await db.execute<{ found: boolean; recent: number }>(sql`
    select
      exists (select 1 from ${communityPosts} p where p.id = ${postId}::uuid) as found,
      (select count(*)::int from ${communityPostComments} c where c.user_id = ${userId}::uuid and c.created_at >= ${since}::timestamptz) as recent`);
  if (!before.found) throw new AppError(404, 'NOT_FOUND', 'Post not found');
  if (before.recent >= MAX_COMMENTS_A_DAY) {
    throw new AppError(429, 'TOO_MANY_COMMENTS', `You can write ${MAX_COMMENTS_A_DAY} comments a day. Try again tomorrow.`);
  }
  await db.insert(communityPostComments).values({ postId, userId, body });
  const [thread, total] = await Promise.all([listComments(userId, postId), commentCount(postId)]);
  return { ...thread, commentCount: total };
}

/** Removes a comment: its writer can, and so can the owner of the post it is under. */
export async function deleteComment(userId: string, postId: string, commentId: string) {
  const postOwner = await postAuthor(postId);
  const [deleted] = await db
    .delete(communityPostComments)
    .where(
      and(
        eq(communityPostComments.id, commentId),
        eq(communityPostComments.postId, postId),
        postOwner === userId ? undefined : eq(communityPostComments.userId, userId),
      ),
    )
    .returning({ id: communityPostComments.id });
  if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Comment not found');
  return { id: deleted.id, commentCount: await commentCount(postId) };
}
