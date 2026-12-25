import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Person } from '@/api/types';
import { useChatThreads, useDietitianMe, useLeaveDietitian } from '@/hooks/dietitian';
import { confirm } from '@/lib/confirm';
import { toast } from '@/lib/toast';
import { useTheme } from '@/theme';
import { Button } from './Button';
import { T } from './T';
import { Card, InlineError } from './ui';

/**
 * For someone who has a dietitian: who that is, what they can see, a way to write to them
 * and a way to stop. Draws nothing for everyone else.
 */
export function MyDietitianCard() {
  const me = useDietitianMe();
  const dietitians = me.data?.dietitians ?? [];
  // Asked for only by someone who has a dietitian: it is what the count on the Chat button comes from.
  const threads = useChatThreads(dietitians.length > 0);
  if (dietitians.length === 0) return null;

  return (
    <>
      {dietitians.map(({ user }) => (
        <DietitianCard key={user.id} dietitian={user} unread={threads.data?.find(t => t.user.id === user.id)?.unread ?? 0} />
      ))}
    </>
  );
}

function DietitianCard({ dietitian, unread }: { dietitian: Person; unread: number }) {
  const { c } = useTheme();
  const leave = useLeaveDietitian();

  async function stopSharing() {
    const sure = await confirm(
      `Stop sharing with ${dietitian.name}?`,
      `${dietitian.name} will no longer see your diary or your reports, and cannot send you meal plans. The two of you will not be able to message each other either.`,
      'Stop sharing',
    );
    if (!sure) return;
    leave.mutate(dietitian.id, { onSuccess: () => toast(`You no longer share with ${dietitian.name}`) });
  }

  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: c.brandSoft }]}>
          <Ionicons name="medkit-outline" size={22} color={c.brand} />
        </View>
        <View style={styles.words}>
          <T v="strong">{dietitian.name} is your dietitian</T>
          <T v="small" color="textMuted">
            They can see your diary and reports, and send you meal plans.
          </T>
        </View>
      </View>

      <InlineError error={leave.error} />

      <View>
        <Button
          title={unread > 0 ? 'Chat · new messages' : 'Chat'}
          icon="chatbubble-ellipses-outline"
          onPress={() => router.push({ pathname: '/chat/[userId]', params: { userId: dietitian.id, name: dietitian.name } })}
        />
        {unread > 0 && (
          // Sits on the button's corner; taps go through it to the button.
          <View accessible={false} style={[styles.badge, { backgroundColor: c.danger, borderColor: c.surface }]}>
            <T v="caption" num style={styles.badgeText}>
              {unread > 99 ? '99+' : unread}
            </T>
          </View>
        )}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy: leave.isPending }}
        disabled={leave.isPending}
        hitSlop={8}
        onPress={stopSharing}
        style={({ pressed }) => [styles.stop, (pressed || leave.isPending) && { opacity: 0.5 }]}
      >
        <T v="label" color="textMuted">
          {leave.isPending ? 'Stopping…' : 'Stop sharing with them'}
        </T>
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, gap: 2 },
  badge: {
    position: 'absolute',
    pointerEvents: 'none',
    top: -6,
    right: -4,
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#FFFFFF', fontWeight: '700' },
  stop: { alignSelf: 'center', minHeight: 32, justifyContent: 'center', paddingHorizontal: 12 },
});
