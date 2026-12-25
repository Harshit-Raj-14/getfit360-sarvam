import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ShareDirection, SharePerson } from '@/api/types';
import { Button, tap } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { SendReportSheet } from '@/components/SendReportSheet';
import { T } from '@/components/T';
import { Card, Empty, ErrorState, Loading, Segmented } from '@/components/ui';
import { useSharePeople } from '@/hooks/queries';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { timeAgo } from '@/lib/dates';
import { useTheme } from '@/theme';

const TABS: { value: ShareDirection; label: string }[] = [
  { value: 'in', label: 'Shared with me' },
  { value: 'out', label: 'Shared by me' },
];
const SHOWS = ['shares'];

/** Reports other people sent to this user, and the ones this user sent: one row per person. */
export default function SharedReports() {
  const { c } = useTheme();
  const [direction, setDirection] = useState<ShareDirection>('in');
  /** The sheet that asks which day to share and with whom. */
  const [sending, setSending] = useState(false);
  const people = useSharePeople(direction);
  useRefreshOnFocus(SHOWS);

  return (
    <Screen
      nav="back"
      title="Shared reports"
      onRefresh={() => people.refetch()}
      refreshing={people.isRefetching}
      // Always within reach, however many reports have been shared already.
      footer={<Button title="Share a report" icon="paper-plane-outline" onPress={() => setSending(true)} />}
    >
      <SendReportSheet visible={sending} onClose={() => setSending(false)} />

      <Segmented options={TABS} value={direction} onChange={setDirection} />

      {people.isPending ? (
        <Loading shape="list" />
      ) : people.isError ? (
        <ErrorState error={people.error} onRetry={() => people.refetch()} />
      ) : (
        <>
          <View style={styles.sectionHead}>
            <Ionicons name="paper-plane-outline" size={16} color={c.textMuted} />
            <T v="label" color="textMuted" style={{ flex: 1 }}>
              {direction === 'in' ? 'Sent to you' : 'Sent by you'}
            </T>
          </View>
          {people.data.people.length === 0 ? (
            <Card>
              <Empty
                icon="documents-outline"
                title={direction === 'in' ? 'No reports yet' : 'You have not shared a report yet'}
                hint={
                  direction === 'in'
                    ? 'When someone shares a daily report with your username, it shows here.'
                    : 'Tap “Share a report” below, pick the day and enter a username. They see the whole report in their app.'
                }
              />
            </Card>
          ) : (
            <Card padded={false}>
              {people.data.people.map((p, i) => (
                <PersonRow
                  key={p.user.id}
                  name={p.user.name}
                  username={p.user.username}
                  detail={`${reportsText(p.reports)} · ${timeAgo(p.latestAt)}`}
                  unseen={p.unseen}
                  first={i === 0}
                  onPress={() => router.push({ pathname: '/shared/[userId]', params: { userId: p.user.id, direction } })}
                />
              ))}
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

const reportsText = (n: number) => (n === 0 ? 'No reports yet' : n === 1 ? '1 report' : `${n} reports`);

/** One person: their initial, name, how many reports, and a count of the ones not opened yet. */
export function PersonRow({
  name,
  username,
  detail,
  unseen = 0,
  first,
  onPress,
}: Pick<SharePerson['user'], 'name' | 'username'> & { detail: string; unseen?: number; first: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}. ${detail}${unseen ? `. ${unseen} new` : ''}`}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, pressed && { opacity: 0.6 }]}
    >
      <View style={[styles.avatar, { backgroundColor: c.brandSoft }]}>
        <T v="strong" color="brand">
          {name.charAt(0).toUpperCase()}
        </T>
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <T v="strong" numberOfLines={1}>
          {name}
          {username && username !== name && (
            <T v="small" color="textMuted">
              {'  '}@{username}
            </T>
          )}
        </T>
        <T v="caption" color="textMuted" num>
          {detail}
        </T>
      </View>
      {unseen > 0 && (
        <View style={[styles.badge, { backgroundColor: c.danger }]}>
          <T v="caption" num style={{ color: '#FFFFFF', fontWeight: '700' }}>
            {unseen}
          </T>
        </View>
      )}
      <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
});
