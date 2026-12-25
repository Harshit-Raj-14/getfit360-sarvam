import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  type StyleProp,
  StyleSheet,
  TextInput,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CommunityComment, CommunityPost } from '@/api/types';
import { Button, tap } from '@/components/Button';
import { DayReportCard, snapshotDay } from '@/components/DayReportCard';
import { NutritionTiles } from '@/components/NutritionTiles';
import { PhotoViewer } from '@/components/PhotoViewer';
import { Screen } from '@/components/Screen';
import { Sheet } from '@/components/Sheet';
import { T } from '@/components/T';
import { Empty, ErrorState, InlineError, Loading } from '@/components/ui';
import { LIKE, REACTIONS, useCommentActions, useCommunityActions, useCommunityFeed, usePostComments, usePostLikes } from '@/hooks/queries';
import { confirm } from '@/lib/confirm';
import { shortDate, timeAgo } from '@/lib/dates';
import { draftStore } from '@/lib/draft';
import { mealLabel } from '@/lib/meals';
import { formatDuration, formatKm, kindName, paceText } from '@/lib/run';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { font, radius, useTheme } from '@/theme';

type Icon = keyof typeof Ionicons.glyphMap;

/** Meal photos stay on their owner's phone, so a report in the feed shows icons instead. */
const NO_PHOTOS: Record<string, string> = {};

const KIND: Record<CommunityPost['kind'], { label: string; icon: Icon }> = {
  meal: { label: 'Meal', icon: 'restaurant-outline' },
  report: { label: 'Daily report', icon: 'stats-chart-outline' },
  run: { label: 'Run, walk or ride', icon: 'walk-outline' },
};

/** The server takes comments up to this long. */
const MAX_COMMENT = 300;

/** What this tab shows, so that it is brought up to date when it is come back to. */
const COMMUNITY_SHOWS = ['community'];

/**
 * What everyone has shared: meal photos, daily reports, and runs and walks.
 * A card at the top says what can be shared and starts each of the three; under it one post
 * after another, each a card of its own: who posted it and when, the picture, a heart, a
 * comment button and one count of likes, then the words. A like is a heart or one of four
 * other reactions; tapping the count shows who liked it and how.
 */
export default function Community() {
  const { c } = useTheme();
  const feed = useCommunityFeed();
  useRefreshOnFocus(COMMUNITY_SHOWS);
  const posts = feed.data?.pages.flatMap(p => p.posts) ?? [];
  /** The post whose comments are open. */
  const [thread, setThread] = useState<string | null>(null);
  const open = posts.find(p => p.id === thread);

  const shareMeal = () => {
    draftStore.start({ shareToCommunity: true });
    router.push('/log');
  };

  return (
    <Screen flush edges={['left', 'right']} onRefresh={() => feed.refetch()} refreshing={feed.isRefetching && !feed.isFetchingNextPage}>
      <View style={[styles.composer, { backgroundColor: c.surface, borderColor: c.border }]}>
        <View style={styles.composerHead}>
          <Ionicons name="add-circle" size={20} color={c.brand} />
          <T v="strong">Share with the community</T>
        </View>
        <View style={styles.shareRow}>
          <ShareButton icon="camera" label="Meal photo" onPress={shareMeal} />
          <ShareButton icon="stats-chart" label="Today's report" onPress={() => router.push('/share')} />
          {/* Opens the list of tracked runs and walks; each one has its own Post to community. */}
          <ShareButton icon="walk" label="Run, walk or ride" onPress={() => router.push('/run/history')} />
        </View>
      </View>

      {feed.isPending ? (
        <View style={styles.state}>
          <Loading shape="feed" />
        </View>
      ) : feed.isError ? (
        <View style={styles.state}>
          <ErrorState error={feed.error} onRetry={() => feed.refetch()} />
        </View>
      ) : posts.length === 0 ? (
        <View style={styles.state}>
          <Empty icon="people-outline" title="Nothing here yet" hint="Be the first: share a meal photo or today's report." />
        </View>
      ) : (
        <>
          {posts.map(post => (
            <Post key={post.id} post={post} onComments={() => setThread(post.id)} />
          ))}
          {feed.hasNextPage ? (
            <View style={styles.state}>
              <Button title="Show more" variant="secondary" small loading={feed.isFetchingNextPage} onPress={() => feed.fetchNextPage()} />
            </View>
          ) : (
            <View style={styles.caughtUp}>
              <Ionicons name="checkmark-circle-outline" size={44} color={c.brand} />
              <T v="strong">You are all caught up</T>
              <T v="small" color="textMuted" center>
                You have seen every post.
              </T>
            </View>
          )}
        </>
      )}

      {open && <Comments post={open} onClose={() => setThread(null)} />}
    </Screen>
  );
}

/** One thing to share: a plain button with its picture and its name, so it reads as "post this" and nothing else. */
function ShareButton({ icon, label, onPress }: { icon: Icon; label: string; onPress: () => void }) {
  // Light mode: a white button with only the icon in colour. Dark mode keeps its green-tinted button.
  const { c, isDark } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Share: ${label}`}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.shareButton, { backgroundColor: isDark ? c.brandSoft : c.surface }, pressed && { opacity: 0.7 }]}
    >
      <Ionicons name={icon} size={22} color={c.brand} />
      <T v="caption" color={isDark ? 'brand' : 'text'} center numberOfLines={1} style={styles.shareLabel}>
        {label}
      </T>
    </Pressable>
  );
}

/** A person's initial in a circle. */
function Avatar({ name, size = 34 }: { name: string; size?: number }) {
  const { c } = useTheme();
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: c.brandSoft }]}>
      <T v="label" color="brand">
        {name.charAt(0).toUpperCase()}
      </T>
    </View>
  );
}

/** "3 h ago", "now", or the date for something older than a week. */
const when = (iso: string) => {
  const ago = timeAgo(iso);
  return /\d (min|h|d)$/.test(ago) ? `${ago} ago` : ago;
};

/** A meal's numbers in words. */
const mealNumbers = (m: NonNullable<CommunityPost['meal']>) =>
  [`${fmt(m.caloriesKcal)} kcal`, `${fmt(m.proteinG)} g protein`, `${fmt(m.carbsG)} g carbs`, `${fmt(m.fatG)} g fat`, m.fiberG != null ? `${fmt(m.fiberG)} g fibre` : null]
    .filter(Boolean)
    .join(' · ');

/** The numbers that came with a post, on one quiet line. A meal whose numbers are on its photo, or that chose to show none, gives only its meal. */
function facts(post: CommunityPost): string | null {
  if (post.meal) {
    const m = post.meal;
    return m.showNutrition === undefined ? `${mealLabel(m.mealType)} · ${mealNumbers(m)}` : mealLabel(m.mealType);
  }
  if (post.run) {
    const r = post.run;
    return [`${formatKm(r.distanceM)} km`, formatDuration(r.durationS), paceText(r.kind, r.distanceM, r.durationS), `${fmt(r.caloriesKcal)} kcal`].filter(Boolean).join(' · ');
  }
  return null;
}

function Post({ post, onComments }: { post: CommunityPost; onComments: () => void }) {
  const { c } = useTheme();
  const { like, remove, report } = useCommunityActions();
  const [error, setError] = useState<unknown>(null);
  const kind = KIND[post.kind];
  const name = post.isMine ? 'You' : post.author.name;
  const about = `${post.run ? kindName(post.run.kind) : kind.label}${post.kind === 'report' && post.logDate ? ` for ${shortDate(post.logDate)}` : ''}`;
  const numbers = facts(post);
  const foods = post.meal?.items.length ? post.meal.items.join(', ') : post.run ? post.run.title : null;
  /** Goes up with every double tap, so the big heart over the picture plays again each time. */
  const [burst, setBurst] = useState(0);
  /** The reaction just left, which swells over the picture the same way. */
  const [reacted, setReacted] = useState<{ n: number; emoji: string } | null>(null);
  // The heart button gives a little bounce when a like lands.
  const [bounce] = useState(() => new Animated.Value(1));
  function pop() {
    bounce.setValue(0.7);
    Animated.spring(bounce, { toValue: 1, friction: 3, tension: 180, useNativeDriver: true }).start();
  }

  /** Two quick taps on the picture like the post. They never take a like back; the heart button does that. */
  function likeByDoubleTap() {
    tap();
    setBurst(n => n + 1);
    pop();
    if (!post.likedByMe) like.mutate({ id: post.id, like: true, reaction: LIKE });
  }

  /** Hands the post to another app: its picture's address with the words that came with it. */
  async function sendOn() {
    tap();
    // The picture's address carries no tiles, so a meal that showed its numbers sends them in words.
    const sent = post.meal?.showNutrition ? `${mealLabel(post.meal.mealType)} · ${mealNumbers(post.meal)}` : numbers;
    const words = [`${post.author.name} on GetFit 360`, post.message, sent, post.imageUrl].filter(Boolean).join('\n');
    try {
      await Share.share({ message: words });
    } catch {
      // Browsers without a share sheet: nothing to hand it to.
      toast('Sharing is not available here');
    }
  }

  /** The row of reactions to choose from, opened from the like button. */
  const [picking, setPicking] = useState(false);
  /** Who liked it and how, opened from the count. */
  const [likesOpen, setLikesOpen] = useState(false);
  const myReaction = post.myReaction ?? (post.likedByMe ? LIKE : null);
  const reactions = post.reactions ?? [];

  /** Likes with a reaction, changes the one already left, or takes it back when the same one is tapped again. */
  function react(emoji: string) {
    tap();
    setPicking(false);
    if (myReaction === emoji) {
      like.mutate({ id: post.id, like: false });
      return;
    }
    pop();
    if (emoji === LIKE) setBurst(n => n + 1);
    else setReacted(was => ({ n: (was?.n ?? 0) + 1, emoji }));
    like.mutate({ id: post.id, like: true, reaction: emoji });
  }

  /** The owner can take their post down; anyone else can flag it, which hides it for them. */
  async function onMenu() {
    setError(null);
    try {
      if (post.isMine) {
        if (!(await confirm('Delete this post?', 'It will be removed from the community for everyone.', 'Delete'))) return;
        await remove.mutateAsync(post.id);
        toast('Post deleted');
      } else {
        if (!(await confirm('Report this post?', 'Tell us it does not belong here. You will no longer see it.', 'Report'))) return;
        await report.mutateAsync(post.id);
        toast('Thanks. The post is hidden for you');
      }
    } catch (err) {
      setError(err);
    }
  }

  return (
    <View style={[styles.post, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View style={styles.postHead}>
        <Avatar name={post.author.name} size={38} />
        <View style={{ flex: 1 }}>
          <T v="label" numberOfLines={1} style={styles.name}>
            {name}
          </T>
          <View style={styles.aboutRow}>
            <Ionicons name={post.run ? (post.run.kind === 'ride' ? 'bicycle-outline' : 'walk-outline') : kind.icon} size={12} color={c.textMuted} />
            <T v="caption" color="textMuted" numberOfLines={1} style={{ flexShrink: 1 }}>
              {about} · {when(post.createdAt)}
            </T>
          </View>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={post.isMine ? 'Delete this post' : 'Report this post'} hitSlop={12} onPress={onMenu} style={styles.more3}>
          <Ionicons name="ellipsis-horizontal" size={20} color={c.textMuted} />
        </Pressable>
      </View>

      {/* Every picture sits in the same rounded frame, whatever shape it was made with. */}
      <View style={[styles.media, { backgroundColor: c.surfaceAlt }]}>
        {post.imageUrl ? (
          <PostImage uri={post.imageUrl} fit={post.kind === 'meal' ? 'fill' : 'whole'} onLike={likeByDoubleTap} />
        ) : (
          // One shared before reports were pictures has only its data, and is drawn from that.
          post.report && <ReportPreview report={post.report} onLike={likeByDoubleTap} />
        )}
        {post.imageUrl && post.meal?.showNutrition && <NutritionTiles meal={post.meal} />}
        {burst > 0 && <HeartBurst key={burst} />}
        {reacted && <HeartBurst key={`r${reacted.n}`} emoji={reacted.emoji} />}
      </View>

      {/* The reactions to choose from. Any of them is a like; the lit one is yours. */}
      {picking && (
        <View style={[styles.picker, { backgroundColor: c.surfaceAlt }]}>
          {REACTIONS.map(emoji => (
            <Pressable
              key={emoji}
              accessibilityRole="button"
              accessibilityState={{ selected: myReaction === emoji }}
              accessibilityLabel={myReaction === emoji ? `Take back your ${emoji}` : `React with ${emoji}`}
              onPress={() => react(emoji)}
              style={({ pressed }) => [styles.pick, myReaction === emoji && { backgroundColor: c.brandSoft }, pressed && { transform: [{ scale: 1.3 }] }]}
            >
              <T style={styles.pickEmoji}>{emoji}</T>
            </Pressable>
          ))}
        </View>
      )}

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: !!myReaction }}
          accessibilityLabel={myReaction ? `Take back your ${myReaction}` : 'Like this post'}
          accessibilityHint="Hold to choose a reaction"
          hitSlop={8}
          delayLongPress={250}
          onLongPress={() => {
            tap();
            setPicking(true);
          }}
          onPress={() => react(myReaction ?? LIKE)}
          style={({ pressed }) => pressed && { opacity: 0.6 }}
        >
          <Animated.View style={{ transform: [{ scale: bounce }] }}>
            {myReaction && myReaction !== LIKE ? (
              <T style={styles.myReaction}>{myReaction}</T>
            ) : (
              <Ionicons name={myReaction ? 'heart' : 'heart-outline'} size={25} color={myReaction ? c.danger : c.text} />
            )}
          </Animated.View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: picking }}
          accessibilityLabel="Choose a reaction"
          hitSlop={8}
          onPress={() => {
            tap();
            setPicking(open => !open);
          }}
          style={({ pressed }) => pressed && { opacity: 0.6 }}
        >
          <Ionicons name={picking ? 'happy' : 'happy-outline'} size={23} color={picking ? c.brand : c.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Comments on this post"
          hitSlop={8}
          onPress={() => {
            tap();
            onComments();
          }}
          style={({ pressed }) => [styles.action, pressed && { opacity: 0.6 }]}
        >
          <Ionicons name="chatbubble-outline" size={22} color={c.text} />
          {post.commentCount > 0 && (
            <T v="label" num>
              {fmt(post.commentCount)}
            </T>
          )}
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable accessibilityRole="button" accessibilityLabel="Send this post to someone" hitSlop={8} onPress={sendOn} style={({ pressed }) => pressed && { opacity: 0.6 }}>
          <Ionicons name="paper-plane-outline" size={22} color={c.text} />
        </Pressable>
      </View>

      {/* One count for every kind of like, with the reactions that make it up. A tap says who and how. */}
      {post.likeCount > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${post.likeCount} ${post.likeCount === 1 ? 'like' : 'likes'}. See who liked this`}
          hitSlop={6}
          onPress={() => {
            tap();
            setLikesOpen(true);
          }}
          style={({ pressed }) => [styles.likes, pressed && { opacity: 0.6 }]}
        >
          <View style={styles.likeEmojis}>
            {reactions.slice(0, 3).map((r, i) => (
              <View key={r.emoji} style={[styles.likeEmoji, { backgroundColor: c.surfaceAlt, borderColor: c.surface }, i > 0 && styles.likeEmojiNext]}>
                <T style={styles.likeEmojiText}>{r.emoji}</T>
              </View>
            ))}
          </View>
          <T v="label" num style={styles.name}>
            {fmt(post.likeCount)} {post.likeCount === 1 ? 'like' : 'likes'}
          </T>
        </Pressable>
      )}
      {likesOpen && <Likes postId={post.id} reactions={reactions} total={post.likeCount} onClose={() => setLikesOpen(false)} />}

      <View style={styles.postBody}>
        {post.message && (
          <T v="small">
            <T v="label" style={styles.name}>
              {name}
            </T>
            {'  '}
            {post.message}
          </T>
        )}
        {numbers && (
          <T v="small" color="textMuted" num>
            {numbers}
          </T>
        )}
        {foods && (
          <T v="small" color="textMuted" numberOfLines={2}>
            {foods}
          </T>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Comments on this post"
          hitSlop={6}
          onPress={() => {
            tap();
            onComments();
          }}
          style={{ gap: 3 }}
        >
          {/* The newest comment shows without opening anything, so a conversation is seen to be going on. */}
          {post.latestComment && (
            <T v="small" numberOfLines={2}>
              <T v="label" style={styles.name}>
                {post.latestComment.name}
              </T>
              {'  '}
              {post.latestComment.body}
            </T>
          )}
          <T v="small" color="textFaint">
            {post.commentCount === 0 ? 'Add a comment…' : post.commentCount === 1 ? 'Reply…' : `View all ${fmt(post.commentCount)} comments`}
          </T>
        </Pressable>
        <InlineError error={error} />
      </View>
    </View>
  );
}

/** Who liked a post and how: every like, or only the hearts, only the fires... */
function Likes({ postId, reactions, total, onClose }: { postId: string; reactions: { emoji: string; count: number }[]; total: number; onClose: () => void }) {
  const { c } = useTheme();
  const likes = usePostLikes(postId);
  /** The reaction being looked at; null is all of them. */
  const [only, setOnly] = useState<string | null>(null);
  const people = (likes.data?.likes ?? []).filter(l => only === null || l.reaction === only);
  const tabs = [{ emoji: null as string | null, count: total }, ...reactions];

  return (
    <Sheet visible onClose={onClose} title="Likes">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.likeTabs}>
        {tabs.map(tab => {
          const on = tab.emoji === only;
          return (
            <Pressable
              key={tab.emoji ?? 'all'}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${tab.emoji ?? 'All'}: ${tab.count}`}
              onPress={() => {
                tap();
                setOnly(tab.emoji);
              }}
              style={[styles.likeTab, { backgroundColor: on ? c.brandSoft : c.surfaceAlt, borderColor: on ? c.brand : 'transparent' }]}
            >
              <T v="label" color={on ? 'brand' : 'text'}>
                {tab.emoji ?? 'All'}
              </T>
              <T v="label" num color={on ? 'brand' : 'textMuted'}>
                {fmt(tab.count)}
              </T>
            </Pressable>
          );
        })}
      </ScrollView>
      {likes.isPending ? (
        <Loading />
      ) : likes.isError ? (
        <ErrorState error={likes.error} onRetry={() => likes.refetch()} />
      ) : (
        people.map(person => (
          <View key={person.user.id} style={styles.liker}>
            <Avatar name={person.user.name} size={36} />
            <T v="small" style={[styles.name, { flex: 1 }]} numberOfLines={1}>
              {person.isMe ? 'You' : person.user.name}
            </T>
            <T style={styles.likerEmoji}>{person.reaction}</T>
          </View>
        ))
      )}
    </Sheet>
  );
}


/** The big heart that swells over a picture when it is liked with a double tap, then fades away. With `emoji`, the reaction just left does the same. */
function HeartBurst({ emoji }: { emoji?: string }) {
  const [life] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.sequence([
      Animated.spring(life, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }),
      Animated.timing(life, { toValue: 2, duration: 260, delay: 260, useNativeDriver: true }),
    ]).start();
  }, [life]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        styles.burst,
        {
          opacity: life.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 0] }),
          transform: [{ scale: life.interpolate({ inputRange: [0, 1, 2], outputRange: [0.3, 1, 1.25] }) }],
        },
      ]}
    >
      {emoji ? <T style={styles.burstEmoji}>{emoji}</T> : <Ionicons name="heart" size={104} color="#FFFFFF" />}
    </Animated.View>
  );
}

/** How much of a report drawn from its data shows in the feed before a tap opens the rest. */
const REPORT_PREVIEW_HEIGHT = 420;

/** A report kept as data: the top of its card in the feed, and the whole of it, to scroll through, on a tap. */
function ReportPreview({ report, onLike }: { report: NonNullable<CommunityPost['report']>; onLike: () => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const card = (
    <DayReportCard
      day={snapshotDay(report)}
      insights={report.insights}
      activities={report.activities}
      runs={report.runs}
      firstName={report.firstName ?? undefined}
      photos={NO_PHOTOS}
      // Edge to edge, like every other post in the feed.
      square
    />
  );

  return (
    <>
      <DoubleTap
        label="Report. Tap to see all of it, double tap to like"
        onSingle={() => setOpen(true)}
        onDouble={onLike}
        style={{ maxHeight: REPORT_PREVIEW_HEIGHT, overflow: 'hidden' }}
      >
        {card}
        <View style={styles.more}>
          <Ionicons name="expand-outline" size={13} color="#FFFFFF" />
          <T v="caption" style={{ color: '#FFFFFF' }}>
            Tap to see all of it
          </T>
        </View>
      </DoubleTap>
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
          <View style={styles.reportBar}>
            <T v="strong" style={{ flex: 1 }}>
              Daily report
            </T>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={12}
              onPress={() => setOpen(false)}
              style={[styles.menu, { backgroundColor: c.surfaceAlt }]}
            >
              <Ionicons name="close" size={18} color={c.text} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>{card}</ScrollView>
        </View>
      </Modal>
    </>
  );
}

/** The tallest a picture is drawn in the feed, as width / height. A longer report shows its top; tapping opens all of it. */
const TALLEST = 0.72;

/** A post's picture. A meal photo fills a fixed frame; a report keeps its own shape, cut short if it is very long. */
/** Two taps closer together than this are a double tap. */
const DOUBLE_TAP_MS = 280;

/**
 * Tells one tap from two. Two quick taps call `onDouble` and a heart pops up over the
 * content; a single tap calls `onSingle` once it is clear no second tap is coming.
 */
function DoubleTap({
  onSingle,
  onDouble,
  label,
  style,
  children,
}: {
  onSingle?: () => void;
  onDouble: () => void;
  label: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const waiting = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heart = useState(() => new Animated.Value(0))[0];
  useEffect(() => () => void (waiting.current && clearTimeout(waiting.current)), []);

  function onPress() {
    if (waiting.current) {
      clearTimeout(waiting.current);
      waiting.current = null;
      onDouble();
      heart.setValue(0);
      Animated.sequence([
        Animated.spring(heart, { toValue: 1, friction: 4, tension: 140, useNativeDriver: true }),
        Animated.delay(350),
        Animated.timing(heart, { toValue: 0, duration: 200, useNativeDriver: true }),
      ]).start();
      return;
    }
    waiting.current = setTimeout(() => {
      waiting.current = null;
      onSingle?.();
    }, DOUBLE_TAP_MS);
  }

  return (
    <Pressable accessibilityRole="imagebutton" accessibilityLabel={label} onPress={onPress} style={style}>
      {children}
      <Animated.View style={[styles.heart, { opacity: heart, transform: [{ scale: heart }] }]}>
        <Ionicons name="heart" size={96} color="#FFFFFF" />
      </Animated.View>
    </Pressable>
  );
}

function PostImage({ uri, fit, onLike }: { uri: string; fit: 'fill' | 'whole'; onLike: () => void }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState(false);
  // Until the report's picture has been measured its shape is unknown, so it starts as a portrait page.
  const [ratio, setRatio] = useState(fit === 'fill' ? 1 : 3 / 4);
  useEffect(() => {
    if (fit !== 'whole') return;
    let current = true;
    Image.getSize(
      uri,
      (width, height) => current && width > 0 && height > 0 && setRatio(width / height),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [uri, fit]);
  if (missing) return null;
  const cut = ratio < TALLEST;

  return (
    <>
      <DoubleTap
        label="Picture. Tap to enlarge, double tap to like"
        onSingle={() => setOpen(true)}
        onDouble={onLike}
        style={{ width: '100%', aspectRatio: Math.max(ratio, TALLEST), overflow: 'hidden', backgroundColor: c.surfaceAlt }}
      >
        <Image
          source={{ uri }}
          resizeMode="cover"
          // A report or a run card comes as a picture with rounded corners of its own. Drawn a
          // little larger than the frame, those corners fall outside it and only the frame's show.
          style={[{ width: '100%', aspectRatio: ratio }, fit === 'whole' && styles.overscan]}
          onError={() => setMissing(true)}
        />
        {cut && (
          <View style={styles.more}>
            <Ionicons name="expand-outline" size={13} color="#FFFFFF" />
            <T v="caption" style={{ color: '#FFFFFF' }}>
              Tap to see all of it
            </T>
          </View>
        )}
      </DoubleTap>
      {cut ? (
        // A long report is read from the top down, at full width, not shrunk to fit the screen.
        <LongPicture uri={uri} ratio={ratio} visible={open} onClose={() => setOpen(false)} />
      ) : (
        <PhotoViewer uri={uri} visible={open} onClose={() => setOpen(false)} label="Picture from this post" />
      )}
    </>
  );
}

/** A picture much taller than the screen, opened in full: as wide as the screen, and scrolled through. */
function LongPicture({ uri, ratio, visible, onClose }: { uri: string; ratio: number; visible: boolean; onClose: () => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
        <View style={styles.reportBar}>
          <T v="strong" style={{ flex: 1 }}>
            Daily report
          </T>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={12} onPress={onClose} style={[styles.menu, { backgroundColor: c.surfaceAlt }]}>
            <Ionicons name="close" size={18} color={c.text} />
          </Pressable>
        </View>
        <ScrollView maximumZoomScale={3} contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
          <Image source={{ uri }} resizeMode="contain" accessibilityLabel="The full report" style={{ width: '100%', aspectRatio: ratio }} />
        </ScrollView>
      </View>
    </Modal>
  );
}

/** A post's comments in a panel from the bottom, with a box to write one. */
function Comments({ post, onClose }: { post: CommunityPost; onClose: () => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const thread = usePostComments(post.id);
  const { add, remove } = useCommentActions(post.id);
  const [text, setText] = useState('');
  const [error, setError] = useState<unknown>(null);
  const body = text.trim();

  async function send() {
    if (!body || add.isPending) return;
    setError(null);
    try {
      await add.mutateAsync(body);
      setText('');
    } catch (err) {
      setError(err);
    }
  }

  async function onRemove(comment: CommunityComment) {
    if (!(await confirm('Delete this comment?', 'It will be removed for everyone.', 'Delete'))) return;
    setError(null);
    remove.mutate(comment.id, { onError: setError });
  }

  const comments = thread.data?.comments ?? [];

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      {/* The panel, with its box to write in, sits on top of the keyboard on both kinds of phone. */}
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.scrim }} behavior="padding">
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close comments" />
          <View style={[styles.panel, { backgroundColor: c.surface, paddingBottom: Math.max(insets.bottom, 12) }]}>
            {/* The little bar that says a panel can be put away, and its name in the middle. */}
            <View style={[styles.grab, { backgroundColor: c.border }]} />
            <View style={[styles.panelHead, { borderBottomColor: c.border }]}>
              <T v="strong" center style={{ flex: 1 }}>
                Comments
              </T>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={12} onPress={onClose} style={styles.panelClose}>
                <Ionicons name="close" size={22} color={c.text} />
              </Pressable>
            </View>

            <ScrollView style={styles.thread} contentContainerStyle={styles.threadList} keyboardShouldPersistTaps="handled">
              {thread.isPending ? (
                <Loading shape="rows" />
              ) : thread.isError ? (
                <ErrorState error={thread.error} onRetry={() => thread.refetch()} />
              ) : comments.length === 0 ? (
                <Empty icon="chatbubbles-outline" title="No comments yet" hint={post.isMine ? 'Replies to your post show here.' : 'Be the first to say something kind.'} />
              ) : (
                comments.map(comment => (
                  <View key={comment.id} style={styles.comment}>
                    <Avatar name={comment.author.name} size={32} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <T v="label" style={styles.name}>
                        {comment.isMine ? 'You' : comment.author.name}
                        <T v="caption" color="textFaint">
                          {'  '}
                          {timeAgo(comment.createdAt)}
                        </T>
                      </T>
                      <T v="small">{comment.body}</T>
                    </View>
                    {comment.canDelete && (
                      <Pressable accessibilityRole="button" accessibilityLabel="Delete this comment" hitSlop={10} onPress={() => onRemove(comment)}>
                        <Ionicons name="trash-outline" size={16} color={c.textFaint} />
                      </Pressable>
                    )}
                  </View>
                ))
              )}
            </ScrollView>

            <View style={styles.composeArea}>
              <InlineError error={error} />
              <View style={[styles.compose, { borderColor: c.border }]}>
                <TextInput
                  accessibilityLabel="Write a comment"
                  placeholder="Add a comment…"
                  placeholderTextColor={c.textFaint}
                  value={text}
                  onChangeText={setText}
                  maxLength={MAX_COMMENT}
                  multiline
                  // A browser would start the box two lines tall; a phone starts it at one and lets it grow.
                  {...(Platform.OS === 'web' ? { numberOfLines: 1 } : null)}
                  // The browser's own focus ring would cut across the rounded box.
                  style={[font, styles.input, { color: c.text }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Send comment"
                  accessibilityState={{ disabled: !body }}
                  disabled={!body || add.isPending}
                  hitSlop={8}
                  onPress={send}
                  style={styles.send}
                >
                  {add.isPending ? (
                    <ActivityIndicator size="small" color={c.brand} />
                  ) : (
                    <T v="label" color="brand" style={[styles.name, !body && { opacity: 0.4 }]}>
                      Post
                    </T>
                  )}
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** The room kept at the sides of everything that is not a picture: the same as every other page (Screen), so the feed lines up with its title. */
const GUTTER = 20;
/** Posts are cards: this much room at the screen's sides, this round, and this much inside. */
const SIDE = 12;
const CARD = 24;
const PAD = 14;

const styles = StyleSheet.create({
  heart: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    pointerEvents: 'none',
    alignItems: 'center',
    justifyContent: 'center',
    // A soft shadow keeps the white heart visible on a pale picture.
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 2 },
  },
  // The page is edge to edge; what is not a picture keeps this much room at its sides.
  composer: { marginHorizontal: SIDE, marginBottom: 14, padding: 14, gap: 12, borderRadius: CARD, borderWidth: StyleSheet.hairlineWidth },
  composerHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  shareRow: { flexDirection: 'row', gap: 10 },
  shareButton: { flex: 1, minHeight: 68, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 6 },
  shareLabel: { fontWeight: '700' },
  state: { paddingHorizontal: GUTTER, paddingVertical: 24 },
  caughtUp: { alignItems: 'center', gap: 6, paddingHorizontal: GUTTER, paddingVertical: 32 },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  post: { marginHorizontal: SIDE, marginBottom: 14, paddingBottom: 14, borderRadius: CARD, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  postHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: PAD, paddingTop: 12, paddingBottom: 10 },
  aboutRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // Names and counts are a little heavier than the words around them.
  name: { fontSize: 14, lineHeight: 19, fontWeight: '700' },
  more3: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  media: { marginHorizontal: 10, borderRadius: 18, overflow: 'hidden' },
  overscan: { transform: [{ scale: 1.045 }] },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingHorizontal: PAD, paddingTop: 12, paddingBottom: 4 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  postBody: { paddingHorizontal: PAD, paddingTop: 8, gap: 4 },
  burst: { alignItems: 'center', justifyContent: 'center' },
  picker: { flexDirection: 'row', alignSelf: 'flex-start', gap: 4, marginLeft: PAD - 4, marginTop: 10, padding: 5, borderRadius: 26 },
  pick: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  pickEmoji: { fontSize: 24, lineHeight: 30 },
  myReaction: { fontSize: 22, lineHeight: 27 },
  likes: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: PAD, paddingTop: 8 },
  likeEmojis: { flexDirection: 'row' },
  likeEmoji: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  likeEmojiNext: { marginLeft: -7 },
  likeEmojiText: { fontSize: 12, lineHeight: 16 },
  likeTabs: { gap: 8 },
  likeTab: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1.5 },
  liker: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  likerEmoji: { fontSize: 20, lineHeight: 26 },
  burstEmoji: { fontSize: 88, lineHeight: 110 },
  menu: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  more: {
    position: 'absolute',
    bottom: 10,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  reportBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 12 },
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  panel: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '80%',
    alignSelf: 'center',
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingTop: 8,
  },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  panelHead: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  panelClose: { position: 'absolute', right: GUTTER },
  thread: { flexGrow: 0, minHeight: 120 },
  threadList: { gap: 18, paddingHorizontal: GUTTER, paddingVertical: 16 },
  comment: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  composeArea: { paddingHorizontal: GUTTER, paddingTop: 4, gap: 8 },
  compose: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 22, paddingLeft: 16, paddingRight: 14, paddingVertical: 4 },
  input: { flex: 1, fontSize: 15, minHeight: 32, maxHeight: 110, paddingVertical: 6 },
  send: { minHeight: 32, justifyContent: 'center' },
});
