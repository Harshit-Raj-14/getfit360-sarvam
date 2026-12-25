import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ClientSummary } from '@/api/dietitianTypes';
import { Button, tap } from '@/components/Button';
import { Avatar } from '@/components/chat/Avatar';
import { clientNames } from '@/components/dietitian/ClientHero';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Empty, ErrorState, Field, InlineError, Loading, ToggleRow } from '@/components/ui';
import { useClients, useLibraryActions, useLibraryPlan } from '@/hooks/dietitian';
import { goBack } from '@/lib/nav';
import { toast } from '@/lib/toast';
import { useTheme } from '@/theme';

/** The search box only earns its place once the list no longer fits on one screen. */
const SEARCH_FROM = 6;
/** The server takes a plan for this many clients in one go. */
const MAX_CLIENTS = 50;

/**
 * Sends a plan of the library to the clients ticked here. Each gets a copy of their own, in
 * their Meal plans and as a card in their chat. With one client ticked, the plan can first be
 * adjusted for that one person.
 */
export default function SendLibraryPlan() {
  const { c } = useTheme();
  const { planId, clientId } = useLocalSearchParams<{ planId: string; clientId?: string }>();
  const plan = useLibraryPlan(planId);
  const clients = useClients();
  const { send } = useLibraryActions();
  const [chosen, setChosen] = useState<string[]>(clientId ? [clientId] : []);
  const [activate, setActivate] = useState(true);
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');

  const all = useMemo(() => clients.data ?? [], [clients.data]);
  const shown = useMemo(() => {
    const words = search.trim().toLowerCase();
    if (!words) return all;
    return all.filter(client => clientNames(client).full.toLowerCase().includes(words) || (client.user.username ?? '').toLowerCase().includes(words));
  }, [all, search]);

  if (!plan.data || clients.isPending || clients.isError) {
    const failed = plan.isError ? plan : clients.isError ? clients : null;
    return (
      <Screen nav="back" title="Send plan">
        {failed ? <ErrorState error={failed.error} onRetry={() => failed.refetch()} /> : <Loading shape="list" />}
      </Screen>
    );
  }

  const data = plan.data;
  const only = chosen.length === 1 ? all.find(client => client.user.id === chosen[0]) : undefined;
  const everyoneShown = shown.length > 0 && shown.every(client => chosen.includes(client.user.id));

  function toggle(id: string) {
    tap();
    setChosen(now => (now.includes(id) ? now.filter(x => x !== id) : [...now, id]));
  }

  function toggleAll() {
    tap();
    const ids = shown.map(client => client.user.id);
    setChosen(now => (everyoneShown ? now.filter(id => !ids.includes(id)) : [...new Set([...now, ...ids])]));
  }

  function onSend() {
    send.mutate(
      { planId: data.id, clientIds: chosen, activate, message: message.trim() || undefined },
      {
        onSuccess: () => {
          toast(only ? `Plan sent to ${clientNames(only).first}` : `Plan sent to ${chosen.length} clients`);
          goBack();
        },
      },
    );
  }

  const tooMany = chosen.length > MAX_CLIENTS;

  return (
    <Screen
      nav="back"
      title="Send plan"
      footer={
        all.length > 0 ? (
          <>
            <InlineError error={tooMany ? `A plan can go to ${MAX_CLIENTS} clients at a time.` : send.error} />
            {only && (
              <Button
                title={`Adjust for ${clientNames(only).first} first`}
                variant="secondary"
                icon="create-outline"
                // The editor opens on a copy of the plan; what is changed there is for this one person.
                onPress={() => router.replace({ pathname: '/dietitian/plan', params: { clientId: only.user.id, fromPlanId: data.id, name: clientNames(only).first } })}
              />
            )}
            <Button
              title={chosen.length === 0 ? 'Choose who gets it' : only ? `Send to ${clientNames(only).first}` : `Send to ${chosen.length} clients`}
              icon="send"
              disabled={chosen.length === 0 || tooMany}
              loading={send.isPending}
              onPress={onSend}
            />
          </>
        ) : undefined
      }
    >
      <View style={[styles.plan, { backgroundColor: c.brandSoft }]}>
        <Ionicons name="restaurant" size={20} color={c.brand} />
        <View style={{ flex: 1 }}>
          <T v="strong" numberOfLines={1}>
            {data.name}
          </T>
          <T v="caption" color="textMuted">
            {data.durationDays > 1 ? `Repeats every ${data.durationDays} days` : 'Same meals every day'} · each client gets their own copy
          </T>
        </View>
      </View>

      {all.length === 0 ? (
        <Card>
          <Empty icon="people-outline" title="No clients yet" hint="Add a client first, then send them this plan." action={<Button title="Add a client" small onPress={() => router.push('/dietitian/add')} />} />
        </Card>
      ) : (
        <>
          <View style={styles.sectionHead}>
            <T v="h2" style={{ flex: 1 }}>
              Who gets it
            </T>
            <Pressable accessibilityRole="button" hitSlop={10} onPress={toggleAll}>
              <T v="label" color="brand">
                {everyoneShown ? 'Clear all' : 'Select all'}
              </T>
            </Pressable>
          </View>

          {all.length >= SEARCH_FROM && (
            <Field
              value={search}
              onChangeText={setSearch}
              placeholder="Search clients"
              accessibilityLabel="Search clients"
              autoCapitalize="none"
              autoCorrect={false}
              clearButtonMode="while-editing"
            />
          )}

          {shown.length === 0 ? (
            <T color="textMuted">No client matches that.</T>
          ) : (
            <Card padded={false}>
              {shown.map((client, i) => (
                <ClientRow key={client.user.id} client={client} first={i === 0} selected={chosen.includes(client.user.id)} onPress={toggle} />
              ))}
            </Card>
          )}

          <Card style={{ paddingVertical: 4 }}>
            <ToggleRow
              title="Start using it today"
              hint="Its meals appear on their home page and when they log a meal. It replaces the plan they follow now."
              value={activate}
              onChange={setActivate}
              last
            />
          </Card>

          <Field
            label="Message to go with it (optional)"
            value={message}
            onChangeText={setMessage}
            placeholder="e.g. Here is your plan for this week. Tap a chef's hat to see how I want it cooked."
            multiline
            maxLength={1000}
          />
        </>
      )}
    </Screen>
  );
}

/** One client to tick: who they are, and the plan they follow now (which this one would replace). */
const ClientRow = React.memo(function ClientRow({ client, first, selected, onPress }: { client: ClientSummary; first: boolean; selected: boolean; onPress: (id: string) => void }) {
  const { c } = useTheme();
  const { full } = clientNames(client);
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={full}
      onPress={() => onPress(client.user.id)}
      style={({ pressed }) => [styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, pressed && { opacity: 0.6 }]}
    >
      <Avatar name={full} size={40} />
      <View style={{ flex: 1 }}>
        <T v="strong" numberOfLines={1}>
          {full}
        </T>
        <T v="caption" color="textMuted" numberOfLines={1}>
          {client.plan ? `Following: ${client.plan.name}` : 'Not following a plan'}
        </T>
      </View>
      <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={selected ? c.brand : c.textFaint} />
    </Pressable>
  );
});

const styles = StyleSheet.create({
  plan: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 64 },
});
