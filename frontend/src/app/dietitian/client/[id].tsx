import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { tap } from '@/components/Button';
import { ClientDiary } from '@/components/dietitian/ClientDayView';
import { ClientGoalSheet } from '@/components/dietitian/ClientGoalSheet';
import { ClientHero, clientNames, type HeroAction } from '@/components/dietitian/ClientHero';
import { ClientNotes } from '@/components/dietitian/ClientNotes';
import { ClientOverview, type ClientTab } from '@/components/dietitian/ClientOverview';
import { ClientPlans } from '@/components/dietitian/ClientPlans';
import { ClientProgress } from '@/components/dietitian/ClientProgress';
import { Screen } from '@/components/Screen';
import { Sheet } from '@/components/Sheet';
import { ErrorState, InlineError, Loading, Row, Segmented } from '@/components/ui';
import { useClient, useClientActions } from '@/hooks/dietitian';
import { confirm } from '@/lib/confirm';
import { today } from '@/lib/dates';
import { goBack } from '@/lib/nav';
import { toast } from '@/lib/toast';
import { useTheme } from '@/theme';

type Tab = ClientTab;

const TABS: { value: Tab; label: string }[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'diary', label: 'Diary' },
  { value: 'progress', label: 'Progress' },
  { value: 'plans', label: 'Plans' },
  { value: 'notes', label: 'Notes' },
];

/** Everything this page shows of one client: the queries named ['dietitian', kind, clientId, …]. */
const ofClient = (clientId: string) => (query: { queryKey: readonly unknown[] }) => query.queryKey[0] === 'dietitian' && query.queryKey[2] === clientId;

/**
 * One client, as their dietitian sees them: an overview of what needs her attention first,
 * then their diary day by day, their progress, their meal plans and her own notes. Everything of the client's is read-only here, except their
 * goal and their plans.
 */
export default function ClientPage() {
  const { c } = useTheme();
  const { id, tab: openOn } = useLocalSearchParams<{ id: string; tab?: string }>();
  const queryClient = useQueryClient();
  const overview = useClient(id);
  const { remove } = useClientActions();
  const [tab, setTab] = useState<Tab>(TABS.some(t => t.value === openOn) ? (openOn as Tab) : 'overview');
  // Kept here, so the day being looked at is still the one on screen after a visit to another tab.
  const [date, setDate] = useState(today());
  const [menu, setMenu] = useState(false);
  const [editingGoal, setEditingGoal] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // What the client logs is read live: coming back to the page (from the chat, from a plan)
  // asks again for everything on it, however recently it was fetched.
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      // The first time is the page opening, which fetches what it needs anyway.
      if (!opened.current) {
        opened.current = true;
        return;
      }
      queryClient.refetchQueries({ type: 'active', predicate: ofClient(id) });
    }, [queryClient, id]),
  );

  const refresh = useCallback(() => {
    setRefreshing(true);
    queryClient.refetchQueries({ type: 'active', predicate: ofClient(id) }).finally(() => setRefreshing(false));
  }, [queryClient, id]);

  const openChat = useCallback(
    (draft?: string) => router.push({ pathname: '/chat/[userId]', params: draft ? { userId: id, draft } : { userId: id } }),
    [id],
  );

  if (overview.isPending || overview.isError) {
    return (
      <Screen nav="back" title="Client">
        {overview.isPending ? <Loading shape="detail" /> : <ErrorState error={overview.error} onRetry={() => overview.refetch()} />}
      </Screen>
    );
  }

  const { client, goal, profile } = overview.data;
  const { first, full } = clientNames(client);
  const setUp = () => router.push({ pathname: '/dietitian/onboard', params: { clientId: id, name: first } });

  function onAction(action: HeroAction) {
    if (action === 'message') openChat();
    else if (action === 'goal') setEditingGoal(true);
    else setTab(action === 'plan' ? 'plans' : 'notes');
  }

  async function removeClient() {
    // Asked over the open menu: a question put while a panel is closing can be lost on an iPhone.
    const yes = await confirm(
      `Remove ${first}?`,
      'You will no longer see their diary or be able to message them. Their account, their diary and the plans you made for them stay as they are.',
      'Remove',
    );
    setMenu(false);
    if (!yes) return;
    setError(null);
    remove.mutate(id, {
      onSuccess: () => {
        toast(`${first} is no longer your client`);
        goBack();
      },
      onError: setError,
    });
  }

  return (
    <Screen
      nav="back"
      title={full}
      onRefresh={refresh}
      refreshing={refreshing}
      // A part of the Overview opens its tab at the top, not halfway down.
      scrollResetKey={tab}
      right={
        <View style={styles.right}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="More"
            hitSlop={6}
            onPress={() => {
              tap();
              setMenu(true);
            }}
            style={[styles.round, { backgroundColor: c.surfaceAlt }]}
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={c.text} />
          </Pressable>
        </View>
      }
    >
      <ClientHero overview={overview.data} onAction={onAction} onSetUp={setUp} />
      <InlineError error={error} />

      <Segmented options={TABS} value={tab} onChange={setTab} />

      {tab === 'overview' && <ClientOverview overview={overview.data} name={first} onTab={setTab} onMessage={() => openChat()} />}
      {tab === 'diary' && <ClientDiary clientId={id} name={first} date={date} onDate={setDate} onMessage={openChat} />}
      {tab === 'progress' && <ClientProgress overview={overview.data} name={first} onEditGoal={() => setEditingGoal(true)} />}
      {tab === 'plans' && <ClientPlans clientId={id} name={first} adherence={overview.data.adherence} />}
      {tab === 'notes' && <ClientNotes clientId={id} name={first} notes={client.notes} />}

      {/* Only there while open, so it starts from the goal in force each time. */}
      {editingGoal && <ClientGoalSheet clientId={id} name={first} goal={goal} profile={profile} onClose={() => setEditingGoal(false)} />}

      <Sheet visible={menu} onClose={() => setMenu(false)} title={full}>
        <View>
          <Row
            title={`Message ${first}`}
            icon="chatbubble-ellipses-outline"
            onPress={() => {
              setMenu(false);
              openChat();
            }}
          />
          {client.onboarded && (
            <Row
              title={goal ? 'Edit their goal' : 'Set a goal'}
              icon="flag-outline"
              onPress={() => {
                setMenu(false);
                setEditingGoal(true);
              }}
            />
          )}
          {!client.onboarded && (
            <Row
              title="Set up their profile"
              icon="person-add-outline"
              onPress={() => {
                setMenu(false);
                setUp();
              }}
            />
          )}
          <Row title={remove.isPending ? 'Removing…' : 'Remove client'} icon="person-remove-outline" danger last onPress={remove.isPending ? undefined : removeClient} />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  right: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  round: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
