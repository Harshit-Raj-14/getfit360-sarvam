import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ChatMessage } from '@/api/dietitianTypes';
import { ApiError, errorMessage } from '@/api/errors';
import { tap } from '@/components/Button';
import { Avatar } from '@/components/chat/Avatar';
import { type Anchor, Bubble, type Pressed } from '@/components/chat/Bubble';
import { Composer } from '@/components/chat/Composer';
import { BAR_WIDTH, menuHeight, ReactionBar } from '@/components/chat/ReactionBar';
import { buildRows, carryOver, type ChatRow, type PendingMessage, upsert } from '@/components/chat/rows';
import { LibraryPicker } from '@/components/dietitian/LibraryPicker';
import { T } from '@/components/T';
import { Empty, ErrorState, Loading } from '@/components/ui';
import { fetchOlderMessages, useChat, useChatActions, useChatThreads, useDietitianMe } from '@/hooks/dietitian';
import { toast } from '@/lib/toast';
import { radius, useTheme } from '@/theme';

/** What a conversation can be opened with, by who is writing. */
const STARTERS = {
  client: ['Hi! I have a question about my plan', 'What should I eat before a workout?', 'Can we change something in my meals?'],
  dietitian: ['How are you feeling today?', 'Great job logging this week!', 'Anything you would like help with?'],
};

/** Short encouragements a dietitian can drop into the box. */
const QUICK_REPLIES = ['Great job!', 'Keep it up', 'Well done on your protein today', 'Remember to drink water', 'How was your day?', 'Try to log every meal'];

/** Closer to the newest message than this counts as being at the bottom. */
const NEAR_BOTTOM = 80;

const NO_MESSAGES: ChatMessage[] = [];

/** The message whose menu is open, and where the menu goes. */
interface Picking extends Pressed {
  top: number;
  left: number;
}

/** One conversation: a dietitian with a client, or a client with their dietitian. `userId` is the other person. */
export default function ChatRoute() {
  const { userId, name, draft } = useLocalSearchParams<{ userId: string; name?: string; draft?: string }>();
  // A different person is a different conversation: nothing typed or loaded carries over.
  return <Conversation key={userId} userId={userId} knownName={name} draft={draft} />;
}

function Conversation({
  userId,
  knownName,
  draft,
}: {
  userId: string;
  /** Shown until the conversation has loaded, if the screen before knew it. */
  knownName?: string;
  /** Words to begin the next message with. */
  draft?: string;
}) {
  const { c } = useTheme();
  const queryClient = useQueryClient();
  const chat = useChat(userId);
  const threads = useChatThreads();
  const me = useDietitianMe();
  const { send, react } = useChatActions(userId);
  const sendToServer = send.mutateAsync;
  const reactOnServer = react.mutateAsync;

  const thread = threads.data?.find(t => t.user.id === userId);
  const myDietitian = me.data?.dietitians.find(d => d.user.id === userId);
  /** What the other person is to this user, where that is known. */
  const role = thread?.role ?? (myDietitian ? 'dietitian' : me.data?.isDietitian ? 'client' : null);
  const name = chat.data?.user.name ?? thread?.user.name ?? myDietitian?.user.name ?? knownName ?? 'Chat';

  // ── the messages ──

  const latest = chat.data?.messages ?? NO_MESSAGES;
  /**
   * `older` holds what is above the server's latest answer: earlier messages that were asked
   * for, and ones pushed out of the answer by newer ones. `latest` is the answer it was last
   * checked against. An answer in which nothing changed is the very same list, so this runs
   * only when something did.
   */
  const [archive, setArchive] = useState({ latest: NO_MESSAGES, older: NO_MESSAGES });
  if (archive.latest !== latest) {
    setArchive({ latest, older: carryOver(archive.latest, archive.older, latest) });
  }
  /** Whether there is more above what was asked for; null until earlier messages were asked for. */
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  /** Messages written here, from the press of send. */
  const [pending, setPending] = useState<PendingMessage[]>([]);
  /** Reactions just picked, shown at once while the server is told. */
  const [picked, setPicked] = useState<Record<string, string | null>>({});
  const [picking, setPicking] = useState<Picking | null>(null);
  /** The message the next one will answer. */
  const [replyingTo, setReplyingTo] = useState<{ id: string; isMine: boolean; body: string } | null>(null);
  /** The dietitian's plan library, open to send this client a plan. */
  const [sendingPlan, setSendingPlan] = useState(false);
  /** The server said the two are not linked while a message was being sent. */
  const [unlinked, setUnlinked] = useState(false);

  const { rows, oldestAt, newestTheirId } = useMemo(() => buildRows(latest, archive.older, pending, picked, name), [latest, archive.older, pending, picked, name]);
  const hasMore = olderHasMore ?? chat.data?.hasMore ?? false;
  const gone = unlinked || (chat.error instanceof ApiError && chat.error.status === 404);

  // Opening the conversation read the other person's messages, so the counts on the lists
  // behind this screen are out of date: once when it has loaded, and again on leaving.
  const loaded = chat.isSuccess;
  useEffect(() => {
    if (!loaded) return;
    const refreshCounts = () => {
      queryClient.invalidateQueries({ queryKey: ['chat', 'threads'] });
      queryClient.invalidateQueries({ queryKey: ['chat', 'unread'] });
      queryClient.invalidateQueries({ queryKey: ['dietitian', 'clients'] });
    };
    refreshCounts();
    return refreshCounts;
  }, [loaded, queryClient]);

  // ── staying at the bottom ──

  const list = useRef<FlatList<ChatRow>>(null);
  const [atBottom, setAtBottom] = useState(true);
  /** The other person's latest message as of the last time the bottom was on screen. */
  const [seenTheirId, setSeenTheirId] = useState<string | null>(null);
  if (atBottom && seenTheirId !== newestTheirId) setSeenTheirId(newestTheirId);
  const hasNew = !atBottom && newestTheirId !== null && newestTheirId !== seenTheirId;

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    // The list is upside down, so its start is the newest message.
    setAtBottom(e.nativeEvent.contentOffset.y < NEAR_BOTTOM);
  }, []);

  const toBottom = useCallback(() => {
    list.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);

  // ── sending ──

  /** Messages go to the server one after another, so they arrive in the order they were written. */
  const line = useRef<Promise<void>>(Promise.resolve());
  const count = useRef(0);

  const deliver = useCallback(
    (key: string, body: string, replyToId?: string | null) => {
      line.current = line.current.then(async () => {
        try {
          const message = await sendToServer({ body, replyToId });
          setPending(all => all.map(p => (p.key === key ? { ...p, failed: false, sent: message } : p)));
        } catch (err) {
          if (err instanceof ApiError && (err.status === 403 || err.status === 404)) setUnlinked(true);
          setPending(all => all.map(p => (p.key === key ? { ...p, failed: true } : p)));
        }
      });
    },
    [sendToServer],
  );

  /** The bubble shows at once with a clock; its tick comes when the server has it. */
  const onSend = useCallback(
    (body: string) => {
      count.current += 1;
      const key = `mine-${Date.now()}-${count.current}`;
      setPending(all => [...all, { key, body, createdAt: new Date().toISOString(), failed: false, replyTo: replyingTo, sent: null }]);
      deliver(key, body, replyingTo?.id);
      setReplyingTo(null);
      // Their own message is always brought into view, wherever they had scrolled to.
      requestAnimationFrame(toBottom);
    },
    [deliver, toBottom, replyingTo],
  );

  /** What is being answered, as the latest render knows it: a retry is asked for from a row drawn earlier. */
  const pendingNow = useRef(pending);
  useEffect(() => {
    pendingNow.current = pending;
  });

  const onRetry = useCallback(
    (key: string, body: string) => {
      setPending(all => all.map(p => (p.key === key ? { ...p, failed: false } : p)));
      deliver(key, body, pendingNow.current.find(p => p.key === key)?.replyTo?.id);
    },
    [deliver],
  );

  // ── reactions ──

  const frame = useRef<View>(null);

  /** Puts the menu just above the bubble, or under it when there is no room above. */
  const onMenu = useCallback((message: Pressed, anchor: Anchor) => {
    frame.current?.measureInWindow((x, y, width, height) => {
      const tall = menuHeight(!message.mine);
      const above = anchor.y - y - tall - 8;
      // Under a bubble too near the top; and never off the bottom, for a bubble taller than the screen.
      const top = above >= 8 ? above : Math.min(anchor.y - y + anchor.height + 8, height - tall - 8);
      const left = Math.max(8, Math.min(message.mine ? anchor.x - x + anchor.width - BAR_WIDTH : anchor.x - x, width - BAR_WIDTH - 8));
      tap();
      setPicking({ ...message, top, left });
    });
  }, []);

  const closeReactions = useCallback(() => setPicking(null), []);

  function onReply() {
    if (!picking) return;
    setReplyingTo({ id: picking.id, isMine: picking.mine, body: picking.body });
    setPicking(null);
  }

  function onCopy() {
    if (!picking) return;
    const { body } = picking;
    setPicking(null);
    Clipboard.setStringAsync(body).then(
      () => toast('Message copied'),
      () => toast('Could not copy the message'),
    );
  }

  /** The plan a message carries opens as the reader has it: the client in their Meal plans, the dietitian on the client's page. */
  const onOpenPlan = useCallback(
    (planId: string) => {
      if (role === 'client') router.push({ pathname: '/dietitian/client/plan', params: { clientId: userId, planId, name } });
      else router.push({ pathname: '/plans/[id]', params: { id: planId } });
    },
    [role, userId, name],
  );

  function onPick(emoji: string) {
    if (!picking) return;
    const { id, reaction: current } = picking;
    // The one already there, picked again, comes off.
    const next = current === emoji ? null : emoji;
    setPicking(null);
    setPicked(all => ({ ...all, [id]: next }));
    reactOnServer({ messageId: id, emoji: next })
      .catch((err: unknown) => toast(errorMessage(err)))
      // The server's answer is in the conversation by now (or the reaction goes back to what it was).
      .finally(() => setPicked(all => Object.fromEntries(Object.entries(all).filter(([messageId]) => messageId !== id))));
  }

  // ── earlier messages ──

  async function loadOlder() {
    if (!oldestAt || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await fetchOlderMessages(userId, oldestAt);
      // They go in above everything on screen, so what the user is looking at does not move.
      setArchive(a => ({ ...a, older: upsert(a.older, page.messages) }));
      setOlderHasMore(page.hasMore);
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setLoadingOlder(false);
    }
  }

  const renderItem = useCallback(
    ({ item }: { item: ChatRow }) => <Bubble {...item} onMenu={onMenu} onRetry={onRetry} onOpenPlan={onOpenPlan} />,
    [onMenu, onRetry, onOpenPlan],
  );

  /** The top of the conversation. (The list is upside down, so its footer is at the top.) */
  const top = hasMore ? (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: loadingOlder }}
      disabled={loadingOlder}
      onPress={() => {
        tap();
        loadOlder();
      }}
      style={({ pressed }) => [styles.earlier, { backgroundColor: c.surface }, pressed && { opacity: 0.7 }]}
    >
      {loadingOlder ? <ActivityIndicator size="small" color={c.brand} /> : <Ionicons name="arrow-up" size={14} color={c.brand} />}
      <T v="label" color="brand">
        Load earlier messages
      </T>
    </Pressable>
  ) : (
    <T v="caption" color="textFaint" center style={styles.beginning}>
      This is the start of your conversation with {name}
    </T>
  );

  const starters = role === 'client' ? STARTERS.dietitian : STARTERS.client;

  return (
    // The bars at the top and bottom are on the surface colour, and so is the room kept for the phone's own edges.
    <SafeAreaView style={{ flex: 1, backgroundColor: c.surface }} edges={['top', 'left', 'right', 'bottom']}>
      {/* Makes room for the keyboard the way Screen does: the app is drawn edge to edge, so
          Android does not shrink the page by itself. The safe area is outside, so the box sits
          right on top of the keyboard with no gap. */}
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
        <View ref={frame} collapsable={false} style={styles.fill}>
          <View style={[styles.bar, { borderBottomColor: c.border }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={12}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
              style={[styles.back, { backgroundColor: c.surfaceAlt }]}
            >
              <Ionicons name="chevron-back" size={20} color={c.text} />
            </Pressable>
            {/* A dietitian is one tap from the client's diary, progress and plans. */}
            <Pressable
              accessibilityRole={role === 'client' ? 'button' : undefined}
              accessibilityLabel={role === 'client' ? `Open ${name}'s page` : undefined}
              disabled={role !== 'client'}
              onPress={() => router.push({ pathname: '/dietitian/client/[id]', params: { id: userId } })}
              style={({ pressed }) => [styles.who, pressed && { opacity: 0.6 }]}
            >
              <Avatar name={name} size={40} />
              <View style={styles.fill}>
                <T v="strong" numberOfLines={1}>
                  {name}
                </T>
                {role && (
                  <T v="caption" color="textMuted" numberOfLines={1}>
                    {role === 'dietitian' ? 'Your dietitian' : 'Your client · tap for their diary'}
                  </T>
                )}
              </View>
            </Pressable>
          </View>

          <View style={[styles.fill, { backgroundColor: c.bg }]}>
            {rows.length > 0 ? (
              <FlatList
                ref={list}
                // Upside down: the newest message is the first row, at the bottom, where the
                // list opens and where it stays when another one comes in.
                inverted
                data={rows}
                keyExtractor={rowKeyOf}
                renderItem={renderItem}
                ListFooterComponent={top}
                style={styles.column}
                contentContainerStyle={styles.messages}
                // Someone reading further up is left where they are when a message arrives;
                // someone at the bottom is taken to it.
                maintainVisibleContentPosition={KEEP_PLACE}
                onScroll={onScroll}
                scrollEventThrottle={32}
                keyboardShouldPersistTaps="handled"
                // An iPhone has no back button to put the keyboard away with.
                keyboardDismissMode={Platform.OS === 'ios' ? 'on-drag' : 'none'}
                showsVerticalScrollIndicator={false}
                initialNumToRender={18}
                maxToRenderPerBatch={12}
                windowSize={11}
              />
            ) : chat.isPending ? (
              <Loading shape="chat" />
            ) : gone ? (
              <View style={styles.middle}>
                <Empty icon="lock-closed-outline" title="You can no longer message this person" hint="The two of you are not connected as dietitian and client any more." />
              </View>
            ) : chat.isError && !chat.data ? (
              <ScrollView contentContainerStyle={styles.middle}>
                <ErrorState error={chat.error} onRetry={() => chat.refetch()} placed />
              </ScrollView>
            ) : (
              <ScrollView contentContainerStyle={styles.middle} keyboardShouldPersistTaps="handled">
                <Empty
                  icon="chatbubbles-outline"
                  title={`Say hello to ${name}`}
                  hint={role === 'client' ? 'A kind word keeps a client going. Start with one of these, or write your own.' : 'Ask anything about your food, your plan or your goals. Start with one of these, or write your own.'}
                />
                <View style={styles.starters}>
                  {starters.map(starter => (
                    <Pressable
                      key={starter}
                      accessibilityRole="button"
                      accessibilityLabel={`Send: ${starter}`}
                      onPress={() => {
                        tap();
                        onSend(starter);
                      }}
                      style={({ pressed }) => [styles.starter, { backgroundColor: c.surface, borderColor: c.border }, pressed && { opacity: 0.7 }]}
                    >
                      <T v="small" style={styles.fill}>
                        {starter}
                      </T>
                      <Ionicons name="send" size={15} color={c.brand} />
                    </Pressable>
                  ))}
                </View>
              </ScrollView>
            )}

            {/* Anyone reading further up has a way straight back to the latest message; it says so when something new came in. */}
            {!atBottom &&
              rows.length > 0 &&
              (hasNew ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="New messages. Go to the latest"
                  onPress={() => {
                    tap();
                    toBottom();
                  }}
                  style={({ pressed }) => [styles.newPill, { backgroundColor: c.brand }, pressed && { opacity: 0.85 }]}
                >
                  <T v="label" style={{ color: c.onBrand }}>
                    New messages
                  </T>
                  <Ionicons name="arrow-down" size={14} color={c.onBrand} />
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Go to the latest message"
                  onPress={() => {
                    tap();
                    toBottom();
                  }}
                  style={({ pressed }) => [styles.toLatest, { backgroundColor: c.surface, borderColor: c.border }, pressed && { opacity: 0.8 }]}
                >
                  <Ionicons name="chevron-down" size={20} color={c.text} />
                </Pressable>
              ))}
          </View>

          {gone ? (
            rows.length > 0 && (
              <View style={[styles.closed, { borderTopColor: c.border }]}>
                <Ionicons name="lock-closed-outline" size={16} color={c.textMuted} />
                <T v="small" color="textMuted" style={styles.fill}>
                  You can no longer message this person.
                </T>
              </View>
            )
          ) : (
            chat.data && (
              <Composer
                onSend={onSend}
                startWith={draft}
                suggestions={role === 'client' && rows.length > 0 ? QUICK_REPLIES : undefined}
                replyingTo={replyingTo ? { who: replyingTo.isMine ? 'yourself' : name, body: replyingTo.body } : null}
                onCancelReply={() => setReplyingTo(null)}
                // Only a dietitian writing to a client has plans to send.
                onAttach={role === 'client' && me.data?.isDietitian ? () => setSendingPlan(true) : undefined}
              />
            )
          )}

          {picking && (
            <ReactionBar
              top={picking.top}
              left={picking.left}
              canReact={!picking.mine}
              current={picking.reaction}
              onPick={onPick}
              onReply={onReply}
              onCopy={onCopy}
              onClose={closeReactions}
            />
          )}
          {sendingPlan && <LibraryPicker clientId={userId} name={name} onClose={() => setSendingPlan(false)} />}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const rowKeyOf = (row: ChatRow) => row.rowKey;

/** Holds the page still when rows are added under what is on screen, unless the user is within a bubble or two of the bottom. */
const KEEP_PLACE = { minIndexForVisible: 0, autoscrollToTopThreshold: NEAR_BOTTOM };

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // Keeps the layout phone-shaped on tablets and the web, as Screen does.
  column: { width: '100%', maxWidth: 560, alignSelf: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  back: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  toLatest: {
    position: 'absolute',
    bottom: 12,
    right: 14,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  messages: { paddingHorizontal: 12, paddingVertical: 12 },
  middle: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 16 },
  starters: { gap: 10, width: '100%', maxWidth: 420, alignSelf: 'center' },
  starter: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 13, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  earlier: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 14, borderRadius: radius.pill, marginBottom: 6 },
  beginning: { marginBottom: 6, paddingHorizontal: 24 },
  newPill: {
    position: 'absolute',
    bottom: 12,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    elevation: 4,
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  closed: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingVertical: 16, borderTopWidth: StyleSheet.hairlineWidth },
});
