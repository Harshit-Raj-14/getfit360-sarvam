import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAuth } from '@/auth/AuthContext';
import { tap } from '@/components/Button';
import { PageTitle, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Row, Segmented } from '@/components/ui';
import { useClients, useMyReferralCode } from '@/hooks/dietitian';
import { setMode } from '@/lib/mode';
import { type AppearanceChoice, radius, setAppearance, useAppearance, useTheme } from '@/theme';

const APPEARANCES: { value: AppearanceChoice; label: string }[] = [
  { value: 'system', label: 'System Default' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** The dietitian herself, in dietitian mode: who is signed in, the way over to her own tracking, and the few settings that belong to the phone. */
export default function Me() {
  const { c } = useTheme();
  const appearance = useAppearance();
  const { status, user, profile, signOut } = useAuth();
  const clients = useClients();
  const referral = useMyReferralCode();

  const contact = user?.email ?? user?.phone ?? '';
  const name = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || profile?.username || contact || 'You';
  const count = clients.data?.length;

  function switchToSelf() {
    tap();
    setMode('self');
    // Her own tracking starts with the questions about her, if she has not answered them yet.
    router.replace(status === 'needsOnboarding' ? '/onboarding' : '/(tabs)');
  }

  return (
    <Screen edges={['top', 'left', 'right']}>
      <PageTitle title="Me" />

      <View style={[styles.profile, { backgroundColor: c.surface }]}>
        <View style={[styles.avatar, { backgroundColor: c.brand }]}>
          <T v="title" style={{ color: c.onBrand }}>
            {name.charAt(0).toUpperCase()}
          </T>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="h2" numberOfLines={1}>
            {name}
          </T>
          {contact !== '' && contact !== name && (
            <T v="small" color="textMuted" numberOfLines={1}>
              {contact}
            </T>
          )}
          <View style={[styles.pill, { backgroundColor: c.brandSoft }]}>
            <Ionicons name="medkit" size={12} color={c.brand} />
            <T v="caption" color="brand" num>
              Dietitian{count === undefined ? '' : ` · ${count} ${count === 1 ? 'client' : 'clients'}`}
            </T>
          </View>
        </View>
      </View>

      {/* The way over to the other face of the account, as one large thing to tap. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Switch to my own tracking"
        onPress={switchToSelf}
        style={({ pressed }) => [styles.switch, { backgroundColor: c.brandSoft }, pressed && { opacity: 0.8 }]}
      >
        <View style={[styles.switchIcon, { backgroundColor: c.surface }]}>
          <Ionicons name="leaf" size={24} color={c.brand} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="strong">Switch to my own tracking</T>
          <T v="small" color="textMuted">
            Your own meals, water and goals. Your practice stays here for when you come back.
          </T>
        </View>
        <Ionicons name="swap-horizontal" size={20} color={c.brand} />
      </Pressable>

      <Card style={{ gap: 10 }}>
        <View>
          <T v="strong">Appearance</T>
          <T v="caption" color="textMuted">
            The app follows your phone unless you choose otherwise.
          </T>
        </View>
        <Segmented options={APPEARANCES} value={appearance} onChange={setAppearance} />
      </Card>

      <Card style={styles.group}>
        <Row icon="person-add-outline" title="Add a client" onPress={() => router.push('/dietitian/add')} />
        <Row icon="key-outline" title="My referral code" value={referral.data?.code} onPress={() => router.push('/dietitian/referral')} />
        <Row icon="shield-checkmark-outline" title="Privacy policy" onPress={() => router.push('/privacy')} />
        <Row icon="document-text-outline" title="Terms and Conditions" onPress={() => router.push('/terms')} />
        <Row icon="log-out-outline" title="Sign out" onPress={signOut} last />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', paddingHorizontal: 8, height: 22, borderRadius: 11, marginTop: 4 },
  switch: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg },
  switchIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  group: { paddingVertical: 4 },
});
