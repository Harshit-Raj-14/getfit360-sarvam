import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ClientSummary } from '@/api/dietitianTypes';
import { Button, tap } from '@/components/Button';
import { byUrgency, isQuiet, lastLoggedWords, needsAttention, QUIET_DAYS, statusOf } from '@/components/dietitian/clientStatus';
import { PageTitle, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Empty, ErrorState, Field, Loading } from '@/components/ui';
import { useClients } from '@/hooks/dietitian';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { fmt } from '@/lib/units';
import { type ColorName, radius, useTheme } from '@/theme';

type Icon = keyof typeof Ionicons.glyphMap;
type Filter = 'all' | 'logged' | 'quiet';

/** What this tab shows, so that it is brought up to date when it is come back to. */
const SHOWS = ['dietitian', 'chat'];
/** The search box only earns its place once the list no longer fits on one screen. */
const SEARCH_FROM = 6;

/** The name a client goes by: the one in their profile, or their username. */
const clientName = (client: ClientSummary) => [client.user.firstName, client.user.lastName].filter(Boolean).join(' ') || client.user.name;
const loggedToday = (client: ClientSummary) => client.today.mealsLogged > 0;

const MATCHES: Record<Filter, (client: ClientSummary) => boolean> = {
  all: () => true,
  logged: loggedToday,
  quiet: isQuiet,
};

/** What a filter with nobody in it says. */
const NOBODY: Record<Filter, { title: string; hint?: string }> = {
  all: { title: 'No clients here' },
  logged: { title: 'Nobody has logged today yet', hint: 'Clients appear here as soon as they log a meal.' },
  quiet: { title: 'Everyone has shown up', hint: `Every client has logged a meal in the last ${QUIET_DAYS} days.` },
};

/**
 * A dietitian's home: her practice today in three numbers, each also a filter, and her clients
 * in three groups: those who need her now (a message waiting, or gone quiet), those whose
 * profile is still to be set up, and those on track.
 */
export default function Clients() {
  const clients = useClients();
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  useRefreshOnFocus(SHOWS);

  const all = clients.data;
  const count = (f: Filter) => all?.filter(MATCHES[f]).length ?? 0;

  const shown = useMemo(() => {
    const words = search.trim().toLowerCase();
    return (all ?? []).filter(
      client =>
        MATCHES[filter](client) &&
        (words === '' ||
          clientName(client).toLowerCase().includes(words) ||
          (client.user.username ?? '').toLowerCase().includes(words) ||
          (client.user.email ?? '').toLowerCase().includes(words)),
    );
  }, [all, filter, search]);

  // The whole practice, unsearched, is shown in groups; a filter or a search is one plain list.
  const grouped = filter === 'all' && search.trim() === '';
  const groups = useMemo(() => {
    if (!grouped) return [];
    const attention = shown.filter(c => c.onboarded && needsAttention(c)).sort(byUrgency);
    const setup = shown.filter(c => !c.onboarded);
    const onTrack = shown.filter(c => c.onboarded && !needsAttention(c));
    return [
      { key: 'attention', title: 'Needs attention', clients: attention },
      { key: 'setup', title: 'Not set up yet', clients: setup },
      { key: 'ontrack', title: 'On track', clients: onTrack },
    ].filter(g => g.clients.length > 0);
  }, [grouped, shown]);

  const addClient = () => router.push('/dietitian/add');
  const total = all?.length ?? 0;

  return (
    <Screen edges={['top', 'left', 'right']} onRefresh={() => clients.refetch()} refreshing={clients.isRefetching}>
      <PageTitle title="Clients" right={total > 0 && <AddButton onPress={addClient} />} />

      {clients.isPending ? (
        <Loading shape="list" />
      ) : clients.isError ? (
        <ErrorState error={clients.error} onRetry={() => clients.refetch()} />
      ) : total === 0 ? (
        <Card style={{ marginTop: 8 }}>
          <Empty
            icon="people-outline"
            title="Your practice starts here"
            hint="Add a client with their email. They read you the code we send them, and from then on their diary, goals and plans are here for you."
            action={<Button title="Add your first client" icon="person-add-outline" onPress={addClient} style={styles.emptyAction} />}
          />
        </Card>
      ) : (
        <>
          {/* The practice today. Each tile is also the way to the clients it counts; tapped again, it shows everyone. */}
          <View style={styles.tiles}>
            {(
              [
                { value: 'all', icon: 'people', tint: 'carbs', label: total === 1 ? 'Client' : 'Clients', n: total },
                { value: 'logged', icon: 'checkmark-circle', tint: 'brand', label: 'Logged today', n: count('logged') },
                { value: 'quiet', icon: 'hourglass', tint: 'danger', label: "Didn't show up", n: count('quiet') },
              ] as { value: Filter; icon: Icon; tint: ColorName; label: string; n: number }[]
            ).map(t => (
              <StatTile
                key={t.value}
                icon={t.icon}
                tint={t.tint}
                value={t.n}
                label={t.label}
                selected={filter === t.value}
                onPress={() => setFilter(filter === t.value ? 'all' : t.value)}
              />
            ))}
          </View>

          {total >= SEARCH_FROM && (
            <Field
              value={search}
              onChangeText={setSearch}
              placeholder="Search by name, username or email"
              accessibilityLabel="Search clients"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              clearButtonMode="while-editing"
            />
          )}

          {shown.length === 0 ? (
            <Card>
              <Empty
                icon={search.trim() ? 'search-outline' : 'happy-outline'}
                title={search.trim() ? 'No client matches that' : NOBODY[filter].title}
                hint={search.trim() ? 'Check the spelling, or look under all clients.' : NOBODY[filter].hint}
                action={
                  filter !== 'all' || search !== '' ? (
                    <Button
                      title="Show all clients"
                      variant="secondary"
                      small
                      onPress={() => {
                        setFilter('all');
                        setSearch('');
                      }}
                    />
                  ) : undefined
                }
              />
            </Card>
          ) : grouped ? (
            groups.map(g => (
              <View key={g.key} style={styles.group}>
                <View style={styles.groupHead}>
                  <T v="caption" color="textFaint" style={styles.groupTitle}>
                    {g.title.toUpperCase()}
                  </T>
                  <T v="caption" color="textFaint" num>
                    {g.clients.length}
                  </T>
                </View>
                {g.clients.map(client => (
                  <ClientCard key={client.user.id} client={client} />
                ))}
              </View>
            ))
          ) : (
            shown.map(client => <ClientCard key={client.user.id} client={client} />)
          )}
        </>
      )}
    </Screen>
  );
}

function AddButton({ onPress }: { onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Add a client"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.add, { backgroundColor: c.brand, opacity: pressed ? 0.85 : 1 }]}
    >
      <Ionicons name="person-add" size={15} color={c.onBrand} />
      <T v="label" style={{ color: c.onBrand }}>
        Add client
      </T>
    </Pressable>
  );
}

/** One number about the practice. Tapping it shows the clients it counts. */
function StatTile({ icon, tint, value, label, selected, onPress }: { icon: Icon; tint: ColorName; value: number; label: string; selected: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${value} ${label}${selected ? ', showing' : ''}`}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.tile, { backgroundColor: c.surface, borderColor: selected ? c[tint] : 'transparent' }, pressed && { opacity: 0.75 }]}
    >
      <View style={styles.tileTop}>
        <Ionicons name={icon} size={18} color={c[tint]} />
        <T v="h2" num>
          {value}
        </T>
      </View>
      <T v="caption" color="textMuted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
        {label}
      </T>
    </Pressable>
  );
}

/**
 * A client at a glance: how they are doing in one coloured line, today's calories against
 * their target, their streak, this week and their plan. Opens the client.
 */
const ClientCard = React.memo(function ClientCard({ client }: { client: ClientSummary }) {
  const { c } = useTheme();
  const name = clientName(client);
  const status = statusOf(client);
  const { caloriesKcal, targetKcal } = client.today;
  const share = targetKcal ? Math.min(1, caloriesKcal / targetKcal) : 0;
  const over = !!targetKcal && caloriesKcal > targetKcal;
  const open = (tab?: string) => router.push({ pathname: '/dietitian/client/[id]', params: tab ? { id: client.user.id, tab } : { id: client.user.id } });

  return (
    // Only the top part opens the client: the buttons below it ("Set up", "Send a plan") sit
    // beside it rather than inside it, as a button inside a button is not allowed on the web.
    <View style={[styles.client, { backgroundColor: c.surface }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}. ${status.text}. Last logged ${lastLoggedWords(client).toLowerCase()}`}
        onPress={() => {
          tap();
          open();
        }}
        style={({ pressed }) => [styles.clientMain, pressed && { opacity: 0.8 }]}
      >
        <View style={styles.clientHead}>
          <View style={[styles.avatar, { backgroundColor: c.brandSoft }]}>
            <T v="h2" color="brand">
              {name.charAt(0).toUpperCase()}
            </T>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="strong" numberOfLines={1}>
              {name}
            </T>
            <View style={styles.status}>
              <Ionicons name={status.icon} size={13} color={c[status.color]} />
              <T v="caption" numberOfLines={1} style={{ color: c[status.color], flexShrink: 1 }}>
                {status.text}
              </T>
            </View>
          </View>
          {client.unreadMessages > 0 && (
            <View style={[styles.unread, { backgroundColor: c.danger }]}>
              <T v="caption" num style={styles.unreadText}>
                {client.unreadMessages > 9 ? '9+' : client.unreadMessages}
              </T>
            </View>
          )}
          <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
        </View>

        {client.onboarded && (
          <View style={{ gap: 6 }}>
            <View style={styles.kcal}>
              <T v="caption" color="textMuted" style={{ flex: 1 }}>
                Today
              </T>
              <T v="caption" num color={over ? 'danger' : 'text'}>
                {fmt(caloriesKcal)}
                {targetKcal ? ` / ${fmt(targetKcal)} kcal` : ' kcal'}
              </T>
            </View>
            <View style={[styles.track, { backgroundColor: c.track }]}>
              <View style={[styles.fill, { width: `${Math.round(share * 100)}%`, backgroundColor: over ? c.danger : c.calories }]} />
            </View>
          </View>
        )}

        {client.onboarded && (
          <View style={styles.facts}>
            <Fact icon={client.streak > 0 ? 'flame' : 'flame-outline'} color={client.streak > 0 ? c.fire : c.textFaint} text={client.streak === 1 ? '1 day' : `${client.streak} days`} />
            <Fact icon="calendar-outline" color={c.textFaint} text={`${client.daysLoggedThisWeek}/7 this week`} />
            {!isQuiet(client) && <Fact icon="time-outline" color={c.textFaint} text={lastLoggedWords(client)} />}
          </View>
        )}
      </Pressable>

      {client.onboarded ? (
        <View style={[styles.planRow, { borderTopColor: c.border }]}>
          <Ionicons name={client.plan ? 'restaurant' : 'restaurant-outline'} size={14} color={client.plan ? c.brand : c.textFaint} />
          <T v="caption" color={client.plan ? 'text' : 'textMuted'} style={{ flex: 1 }} numberOfLines={1}>
            {client.plan ? client.plan.name : 'Not on a plan'}
          </T>
          {!client.plan && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Send ${name} a plan`}
              hitSlop={8}
              onPress={() => {
                tap();
                open('plans');
              }}
            >
              <T v="label" color="brand">
                Send a plan
              </T>
            </Pressable>
          )}
        </View>
      ) : (
        <View style={[styles.setup, { backgroundColor: c.surfaceAlt }]}>
          <T v="small" color="textMuted" style={{ flex: 1 }}>
            Answer the questions about body, goal and diet for them.
          </T>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Set up ${name}'s profile`}
            hitSlop={8}
            onPress={() => {
              tap();
              router.push({ pathname: '/dietitian/onboard', params: { clientId: client.user.id, name } });
            }}
            style={({ pressed }) => [styles.setupChip, { backgroundColor: c.brand }, pressed && { opacity: 0.8 }]}
          >
            <T v="label" style={{ color: c.onBrand }}>
              Set up
            </T>
          </Pressable>
        </View>
      )}
    </View>
  );
});

function Fact({ icon, color, text }: { icon: Icon; color: string; text: string }) {
  return (
    <View style={styles.fact}>
      <Ionicons name={icon} size={13} color={color} />
      <T v="caption" num color="textMuted" numberOfLines={1}>
        {text}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  add: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 14, height: 38, borderRadius: 19 },
  emptyAction: { alignSelf: 'stretch', marginTop: 8 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, borderRadius: radius.md, borderWidth: 1.5, paddingVertical: 10, paddingHorizontal: 10, gap: 1 },
  tileTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  group: { gap: 10 },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, paddingHorizontal: 4 },
  groupTitle: { flex: 1, fontWeight: '700', letterSpacing: 1 },
  client: { borderRadius: radius.lg, padding: 16, gap: 12 },
  clientMain: { gap: 12 },
  clientHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  unread: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  unreadText: { color: '#FFFFFF', fontWeight: '700' },
  kcal: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: 6, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10 },
  setup: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.sm, paddingLeft: 12, paddingRight: 8, paddingVertical: 8 },
  setupChip: { height: 32, paddingHorizontal: 14, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
