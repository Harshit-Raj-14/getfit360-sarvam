ALTER TABLE "community_post_likes" ADD COLUMN IF NOT EXISTS "reaction" text DEFAULT '❤️' NOT NULL;--> statement-breakpoint
-- Hand-written: reactions used to be left as one-emoji comments. Each becomes that person's
-- like on the post (the newest one, when someone left several; a like already there keeps
-- its heart), and the comments are removed.
insert into public.community_post_likes (post_id, user_id, reaction, created_at)
select distinct on (c.post_id, c.user_id) c.post_id, c.user_id, c.body, c.created_at
from public.community_post_comments c
where c.body in ('🔥', '👏', '💪', '😍')
order by c.post_id, c.user_id, c.created_at desc
on conflict (post_id, user_id) do update set reaction = excluded.reaction;
--> statement-breakpoint
delete from public.community_post_comments where body in ('🔥', '👏', '💪', '😍');
