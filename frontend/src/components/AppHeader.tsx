import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useChatThreads, useDietitianMe } from '@/hooks/dietitian';
import { useDay } from '@/hooks/queries';
import { today } from '@/lib/dates';
import { toast } from '@/lib/toast';
import { useTheme } from '@/theme';
import { tap } from './Button';
import { ProfileButton } from './ProfileButton';
import { T } from './T';

/**
 * The bar at the top of every tab: the chat with one's dietitian on the left, the logging
 * streak and the way into the profile on the right. Drawn once by the tabs' layout, above the
 * tab being shown, so it stays put while the page scrolls and is the same on every tab. It
 * makes the room for the phone's status bar itself.
 */
export function AppHeader() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  // Today carries the streak; the home tab asks for the same day, so this is usually already there.
  const streak = useDay(today()).data?.streak;

  return (
    <View style={[styles.bar, { paddingTop: insets.top + 6, backgroundColor: c.bg }]}>
      <View style={styles.inner}>
        <DietitianChatButton />
        <View style={{ flex: 1 }} />
        {/* Always shown once known, even at 0, so there is a way into the streak calendar. */}
        {streak !== undefined && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${streak} day logging streak. Open the streak calendar`}
            hitSlop={8}
            onPress={() => {
              tap();
              router.push('/streak');
            }}
            style={({ pressed }) => [styles.streak, { backgroundColor: c.surface, opacity: pressed ? 0.6 : 1 }]}
          >
            <Ionicons name={streak > 0 ? 'flame' : 'flame-outline'} size={16} color={streak > 0 ? c.fire : c.textMuted} />
            <T v="label" num color={streak > 0 ? 'text' : 'textMuted'}>
              {streak}
            </T>
          </Pressable>
        )}
        <ProfileButton />
      </View>
    </View>
  );
}

/**
 * The way to write to one's dietitian, always in the same corner. Once a dietitian's code has
 * been used it opens the chat with them (the one with unread messages first, if there are
 * several); before that it leads to Profile and more, where the code is entered.
 */
function DietitianChatButton() {
  const { c } = useTheme();
  const dietitians = useDietitianMe().data?.dietitians ?? [];
  const linked = dietitians.length > 0;
  const threads = useChatThreads(linked).data;
  const unread = threads?.reduce((n, t) => n + (dietitians.some(d => d.user.id === t.user.id) ? t.unread : 0), 0) ?? 0;

  function open() {
    tap();
    if (!linked) {
      toast("Enter your dietitian's code to chat with them");
      router.push('/more');
      return;
    }
    const waiting = dietitians.find(d => threads?.some(t => t.user.id === d.user.id && t.unread > 0));
    const { user } = waiting ?? dietitians[0];
    router.push({ pathname: '/chat/[userId]', params: { userId: user.id, name: user.name } });
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        !linked ? 'Chat with a dietitian. Add their code first' : unread > 0 ? `Chat with your dietitian. ${unread} new messages` : 'Chat with your dietitian'
      }
      hitSlop={8}
      onPress={open}
      style={({ pressed }) => [styles.chat, { backgroundColor: c.surface, opacity: pressed ? 0.6 : 1 }]}
    >
      <Ionicons name="chatbubble-ellipses-outline" size={19} color={linked ? c.brand : c.textMuted} />
      {unread > 0 && (
        <View style={[styles.badge, { backgroundColor: c.danger, borderColor: c.bg }]}>
          <T v="caption" num style={styles.badgeText}>
            {unread > 9 ? '9+' : unread}
          </T>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The same size, and the same badge, as the profile button opposite.
  chat: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: -5,
    right: -6,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#FFFFFF', fontWeight: '700', fontSize: 11, lineHeight: 14 },
  bar: { paddingHorizontal: 20, paddingBottom: 6 },
  // The same column as the pages (Screen), so it lines up with them on tablets and the web.
  inner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center', minHeight: 38 },
  streak: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, height: 34, borderRadius: 17 },
});
