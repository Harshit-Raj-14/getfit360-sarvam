import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ClientOverview, ClientSummary } from '@/api/dietitianTypes';
import { Button, tap } from '@/components/Button';
import { T } from '@/components/T';
import { Card } from '@/components/ui';
import { ageOn, shortDate, toYmd } from '@/lib/dates';
import { GOAL_TYPES, SEXES } from '@/lib/meals';
import { radius, useTheme } from '@/theme';
import { statusOf } from './clientStatus';

type Icon = keyof typeof Ionicons.glyphMap;

/** The name to call a client by, and the one to write in full. */
export function clientNames(client: ClientSummary): { first: string; full: string } {
  const first = client.user.firstName?.trim().split(/\s+/)[0] || client.user.name;
  const full = [client.user.firstName, client.user.lastName].map(part => part?.trim()).filter(Boolean).join(' ') || client.user.name;
  return { first, full };
}

/** "3 Oct 2026" from the moment they became a client; nothing when the date cannot be read. */
function sinceLabel(since: string): string | null {
  const d = new Date(since);
  if (Number.isNaN(d.getTime())) return null;
  return `${shortDate(toYmd(d))} ${d.getFullYear()}`;
}

export type HeroAction = 'message' | 'plan' | 'goal' | 'notes';

/**
 * The top of a client's page, above every tab: who they are in one line (age, sex, goal), how
 * they are doing in another, and the four things a dietitian does most, one tap each. A client
 * whose profile was never filled in gets a way to do it for them instead.
 */
export const ClientHero = React.memo(function ClientHero({
  overview,
  onAction,
  onSetUp,
}: {
  overview: ClientOverview;
  onAction: (action: HeroAction) => void;
  /** Opens the questions about body, goal and diet, to answer on the client's behalf. */
  onSetUp: () => void;
}) {
  const { c } = useTheme();
  const { client, profile, goal } = overview;
  const { first, full } = clientNames(client);
  const since = sinceLabel(client.since);
  const status = statusOf(client);
  const who = [
    profile.dateOfBirth ? `${ageOn(profile.dateOfBirth)} yrs` : null,
    SEXES.find(s => s.value === profile.sex)?.label ?? null,
    goal ? (GOAL_TYPES.find(g => g.value === goal.goalType)?.label ?? null) : null,
  ].filter(Boolean);

  const actions: { key: HeroAction; icon: Icon; label: string; badge?: number }[] = [
    { key: 'message', icon: 'chatbubble-ellipses', label: 'Message', badge: client.unreadMessages },
    { key: 'plan', icon: 'restaurant', label: 'Plan' },
    { key: 'goal', icon: 'flag', label: 'Goal' },
    { key: 'notes', icon: 'create', label: 'Notes' },
  ];

  return (
    <>
      <Card style={styles.card}>
        <View style={styles.top}>
          <View style={[styles.avatar, { backgroundColor: c.brand }]}>
            <T v="title" style={{ color: c.onBrand }}>
              {full.charAt(0).toUpperCase()}
            </T>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="h2" numberOfLines={1}>
              {full}
            </T>
            {who.length > 0 && (
              <T v="small" color="textMuted" numberOfLines={1}>
                {who.join(' · ')}
              </T>
            )}
            <View style={styles.status}>
              <Ionicons name={status.icon} size={13} color={c[status.color]} />
              <T v="caption" numberOfLines={1} style={{ color: c[status.color], flexShrink: 1 }}>
                {status.text}
              </T>
            </View>
          </View>
        </View>

        {client.onboarded && (
          <View style={styles.actions}>
            {actions.map(a => (
              <Pressable
                key={a.key}
                accessibilityRole="button"
                accessibilityLabel={a.badge ? `${a.label}, ${a.badge} unread` : a.key === 'message' ? `Message ${first}` : a.label}
                onPress={() => {
                  tap();
                  onAction(a.key);
                }}
                style={({ pressed }) => [styles.action, { backgroundColor: c.surfaceAlt }, pressed && { opacity: 0.7 }]}
              >
                <View>
                  <Ionicons name={a.icon} size={20} color={c.brand} />
                  {!!a.badge && (
                    <View style={[styles.badge, { backgroundColor: c.danger, borderColor: c.surfaceAlt }]}>
                      <T num style={styles.badgeText}>
                        {a.badge > 9 ? '9+' : a.badge}
                      </T>
                    </View>
                  )}
                </View>
                <T v="caption">{a.label}</T>
              </Pressable>
            ))}
          </View>
        )}

        {since && (
          <T v="caption" color="textFaint" numberOfLines={1}>
            Client since {since}
          </T>
        )}
      </Card>

      {!client.onboarded && (
        <View style={[styles.banner, { backgroundColor: c.gradeCSoft }]}>
          <Ionicons name="person-add" size={22} color={c.gradeC} />
          <View style={{ flex: 1, gap: 8 }}>
            <View>
              <T v="strong">Their profile is not set up yet</T>
              <T v="small" color="textMuted">
                Answer the questions about body, goal and diet for {first}, and they land on their home page when they sign in.
              </T>
            </View>
            <Button title="Set up their profile" small icon="arrow-forward" onPress={onSetUp} style={{ alignSelf: 'flex-start' }} />
          </View>
        </View>
      )}
    </>
  );
});

const styles = StyleSheet.create({
  card: { gap: 14 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 10, borderRadius: radius.sm },
  badge: {
    position: 'absolute',
    top: -6,
    right: -10,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // White on the red of the badge, in both themes.
  badgeText: { color: '#FFFFFF', fontSize: 10, lineHeight: 13, fontWeight: '700' },
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 16, borderRadius: radius.md },
});
