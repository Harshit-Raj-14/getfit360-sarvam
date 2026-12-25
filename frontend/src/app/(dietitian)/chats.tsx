import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import type { ChatThread } from '@/api/dietitianTypes';
import { tap } from '@/components/Button';
import { Avatar } from '@/components/chat/Avatar';
import { listTime } from '@/components/chat/format';
import { Ticks, tickStatusOf } from '@/components/chat/Ticks';
import { PageTitle, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Empty, ErrorState, Loading } from '@/components/ui';
import { useChatThreads } from '@/hooks/dietitian';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { font, radius, useTheme } from '@/theme';

/** What this tab shows, so that it is brought up to date when it is come back to. */
const CHATS_SHOW = ['chat'];

/** The dietitian's conversations with her clients: the ones last written in first, then the clients not written to yet. */
export default function Chats() {
  const { c } = useTheme();
  const threads = useChatThreads();
  useRefreshOnFocus(CHATS_SHOW);
  const [search, setSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  // The list also asks again by itself every little while; the spinner is only for a pull.
  const [pulled, setPulled] = useState(false);
  const onRefresh = () => {
    setPulled(true);
    threads.refetch().finally(() => setPulled(false));
  };

  const wanted = search.trim().toLowerCase();
  // Only clients: a dietitian who has a dietitian of her own meets that one on her own side of the app.
  const clients = (threads.data ?? []).filter(t => t.role === 'client');
  const waiting = clients.filter(t => t.unread > 0).length;
  // With nothing left unread, the list goes back to everyone by itself.
  const onlyUnread = unreadOnly && waiting > 0;
  const named = wanted ? clients.filter(t => t.user.name.toLowerCase().includes(wanted) || (t.user.username ?? '').toLowerCase().includes(wanted)) : clients;
  const found = onlyUnread ? named.filter(t => t.unread > 0) : named;
  const talking = found.filter(hasMessage).sort((a, b) => (a.lastMessage.createdAt < b.lastMessage.createdAt ? 1 : -1));
  const quiet = found.filter(t => !t.lastMessage).sort((a, b) => a.user.name.localeCompare(b.user.name));

  return (
    <Screen edges={['top', 'left', 'right']} onRefresh={onRefresh} refreshing={pulled}>
      <PageTitle title="Chats" />

      {threads.isPending ? (
        <Loading shape="list" />
      ) : threads.isError && !threads.data ? (
        <ErrorState error={threads.error} onRetry={() => threads.refetch()} />
      ) : clients.length === 0 ? (
        <Card>
          <Empty icon="chatbubbles-outline" title="No conversations yet" hint="Add a client and you can write to each other here." />
        </Card>
      ) : (
        <>
          <View style={[styles.search, { backgroundColor: c.surface, borderColor: c.border }]}>
            <Ionicons name="search" size={18} color={c.textFaint} />
            <TextInput
              accessibilityLabel="Search your clients"
              placeholder="Search clients"
              placeholderTextColor={c.textFaint}
              value={search}
              onChangeText={setSearch}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              // The browser's own focus ring would cut across the rounded box.
              style={[font, styles.searchInput, { color: c.text }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
            />
            {search.length > 0 && (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10} onPress={() => setSearch('')}>
                <Ionicons name="close-circle" size={18} color={c.textFaint} />
              </Pressable>
            )}
          </View>

          {waiting > 0 && (
            <View style={styles.filters}>
              {[
                { on: !onlyUnread, label: 'All', set: false },
                { on: onlyUnread, label: `Unread · ${waiting}`, set: true },
              ].map(f => (
                <Pressable
                  key={f.label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: f.on }}
                  onPress={() => {
                    tap();
                    setUnreadOnly(f.set);
                  }}
                  style={[styles.filter, { backgroundColor: f.on ? c.brand : c.surface, borderColor: f.on ? c.brand : c.border }]}
                >
                  <T v="label" style={{ color: f.on ? c.onBrand : c.text }}>
                    {f.label}
                  </T>
                </Pressable>
              ))}
            </View>
          )}

          {found.length === 0 && (
            <Card>
              <Empty icon="search-outline" title="No client by that name" hint="Check the spelling, or search by username." />
            </Card>
          )}

          {talking.length > 0 && (
            <Card padded={false}>
              {talking.map((thread, i) => (
                <ThreadRow key={thread.user.id} thread={thread} first={i === 0} />
              ))}
            </Card>
          )}

          {quiet.length > 0 && (
            <>
              <T v="label" color="textMuted" style={styles.section}>
                Start a conversation
              </T>
              <Card padded={false}>
                {quiet.map((thread, i) => (
                  <ThreadRow key={thread.user.id} thread={thread} first={i === 0} />
                ))}
              </Card>
            </>
          )}
        </>
      )}
    </Screen>
  );
}

const hasMessage = (thread: ChatThread): thread is ChatThread & { lastMessage: NonNullable<ChatThread['lastMessage']> } => thread.lastMessage !== null;

/** One conversation: who, the last thing said, when, and how many of their messages are not read yet. */
const ThreadRow = React.memo(function ThreadRow({ thread, first }: { thread: ChatThread; first: boolean }) {
  const { c } = useTheme();
  const { user, lastMessage: last, unread } = thread;
  // One line, whatever line breaks the message has.
  const words = last ? `${last.attachment?.type === 'plan' ? '🍽 ' : ''}${last.body.replace(/\s+/g, ' ')}` : 'Say hello';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${user.name}. ${last ? `${last.isMine ? 'You: ' : ''}${words}` : 'No messages yet'}${unread ? `. ${unread} not read` : ''}`}
      onPress={() => {
        tap();
        router.push({ pathname: '/chat/[userId]', params: { userId: user.id, name: user.name } });
      }}
      style={({ pressed }) => [styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, pressed && { opacity: 0.6 }]}
    >
      <Avatar name={user.name} size={46} />
      <View style={styles.rowText}>
        <View style={styles.rowLine}>
          <T v="strong" numberOfLines={1} style={styles.grow}>
            {user.name}
          </T>
          {last && (
            <T v="caption" num color={unread > 0 ? 'brand' : 'textFaint'}>
              {listTime(last.createdAt)}
            </T>
          )}
        </View>
        <View style={styles.rowLine}>
          {last?.isMine && <Ticks status={tickStatusOf(last)} size={16} />}
          <T v="small" color={unread > 0 ? 'text' : 'textMuted'} numberOfLines={1} style={[styles.grow, unread > 0 && styles.unreadWords]}>
            {last?.isMine ? 'You: ' : ''}
            {words}
            {last?.reaction ? `  ${last.reaction}` : ''}
          </T>
          {unread > 0 ? (
            <View style={[styles.badge, { backgroundColor: c.brand }]}>
              <T v="caption" num style={[styles.badgeText, { color: c.onBrand }]}>
                {unread > 99 ? '99+' : unread}
              </T>
            </View>
          ) : (
            !last && <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
          )}
        </View>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: 16 },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: 0 },
  filters: { flexDirection: 'row', gap: 8 },
  filter: { height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  section: { marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  rowText: { flex: 1, gap: 3 },
  rowLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  grow: { flex: 1 },
  unreadWords: { fontWeight: '600' },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontWeight: '700' },
});
