import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { errorMessage } from '@/api/errors';
import { resetMockData } from '@/api/mock';
import { useAuth } from '@/auth/AuthContext';
import { tap } from '@/components/Button';
import { ReferralCodeCard } from '@/components/ReferralCodeCard';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Row, Segmented, ToggleRow } from '@/components/ui';
import { useCurrentGoal, usePlanToday, useSettings, useShareSummary, useUpdateSettings } from '@/hooks/queries';
import { useHasCoachVoice } from '@/lib/coachVoice';
import { LANGUAGES, useLanguage } from '@/i18n';
import { anyMocked } from '@/lib/config';
import { confirm } from '@/lib/confirm';
import { GOAL_TYPES } from '@/lib/meals';
import { setMode } from '@/lib/mode';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { type AppearanceChoice, radius, setAppearance, useAppearance, useTheme } from '@/theme';

const APPEARANCES: { value: AppearanceChoice; label: string }[] = [
  { value: 'system', label: 'System Default' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export default function More() {
  const { c } = useTheme();
  const appearance = useAppearance();
  const language = useLanguage();
  const ownVoice = useHasCoachVoice();
  const { user, profile, signOut } = useAuth();
  const goal = useCurrentGoal();
  // Only the name of the plan in use is shown: the plan of the day has it.
  const plan = usePlanToday();

  const name = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || profile?.username || 'You';
  const summary = useShareSummary();
  // Reports not opened yet.
  const waiting = (summary.data?.unseen ?? 0) + (summary.data?.requests ?? 0);
  const activePlan = plan.data?.plan;
  const settings = useSettings();
  const updateSettings = useUpdateSettings();

  // Saved as soon as it is switched: this screen has no Save button.
  async function setReportByEmail(on: boolean) {
    try {
      await updateSettings.mutateAsync({ dailyReportEmail: on });
      toast(on ? 'Your daily report will come by email' : 'Daily report emails turned off');
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  /** A dietitian leaves her own tracking for her practice: a different set of screens altogether. */
  function switchToPractice() {
    setMode('dietitian');
    // Nothing of this face stays open underneath the other.
    if (router.canDismiss()) router.dismissAll();
    router.replace('/(dietitian)');
  }

  async function onResetDemo() {
    if (!(await confirm('Reset demo data?', 'This clears everything stored by the demo on this device.', 'Reset'))) return;
    await resetMockData();
    await signOut();
  }

  return (
    <Screen nav="back" title="Profile">
      {/* The way into the profile page: who is signed in, as one row to tap. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}. Open your profile`}
        onPress={() => {
          tap();
          router.push('/profile');
        }}
        style={({ pressed }) => [styles.profile, { backgroundColor: c.surface, opacity: pressed ? 0.75 : 1 }]}
      >
        <View style={[styles.avatar, { backgroundColor: c.brand }]}>
          <T v="title" style={{ color: c.onBrand }}>
            {name.charAt(0).toUpperCase()}
          </T>
        </View>
        <View style={{ flex: 1 }}>
          <T v="h2" numberOfLines={1}>
            {name}
          </T>
          <T v="small" color="textMuted" numberOfLines={1}>
            {user?.email ?? user?.phone ?? ''}
          </T>
        </View>
        <Ionicons name="chevron-forward" size={18} color={c.textFaint} />
      </Pressable>

      <ReferralCodeCard source="profile" />

      <Card style={styles.group}>
        <Row icon="stats-chart-outline" title="Progress" value="Trends, streaks, weight" onPress={() => router.push('/progress')} />
        <Row
          icon="flag-outline"
          title="Goals"
          value={
            goal.data
              ? `${GOAL_TYPES.find(g => g.value === goal.data!.goalType)!.label} · ${fmt(goal.data.caloriesKcal)} kcal`
              : undefined
          }
          onPress={() => router.push('/goals')}
        />
        <Row
          icon="calendar-outline"
          title="Meal plans"
          value={activePlan?.name ?? 'None active'}
          onPress={() => router.push('/plans')}
        />
        <Row icon="scale-outline" title="Log weight" onPress={() => router.push('/weight')} />
        <Row icon="flame-outline" title="Activity and calories burned" onPress={() => router.push('/exercise')} />
        <Row icon="alarm-outline" title="Meal, water and medicine reminders" onPress={() => router.push('/reminders')} last />
      </Card>

      <Card style={styles.group}>
        <Row
          icon="documents-outline"
          title="Shared reports"
          value={waiting > 0 ? `${waiting} new` : 'With you and by you'}
          onPress={() => router.push('/shared')}
          last
        />
      </Card>

      {settings.data && (
        <Card style={styles.group}>
          <ToggleRow
            title="Email me my daily report"
            hint={`Every day at ${settings.data.dailyReportTime.slice(0, 5)}${user?.email ? ` to ${user.email}` : ''}`}
            value={settings.data.dailyReportEmail}
            onChange={setReportByEmail}
          />
          <Row icon="time-outline" title="Report time and phone alerts" onPress={() => router.push('/reminders')} last />
        </Card>
      )}

      {/* The way over to the other face of the account, as one large thing to tap: the same as on the practice's Me tab. */}
      {user?.isDietitian && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch to dietitian mode"
          onPress={() => {
            tap();
            switchToPractice();
          }}
          style={({ pressed }) => [styles.switch, { backgroundColor: c.brandSoft }, pressed && { opacity: 0.8 }]}
        >
          <View style={[styles.switchIcon, { backgroundColor: c.surface }]}>
            <Ionicons name="medkit" size={24} color={c.brand} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="strong">Switch to dietitian mode</T>
            <T v="small" color="textMuted">
              Your clients, plans and chats. Your own tracking stays here for when you come back.
            </T>
          </View>
          <Ionicons name="swap-horizontal" size={20} color={c.brand} />
        </Pressable>
      )}

      <Card style={styles.group}>
        <Row
          icon="language-outline"
          title="Language"
          // Written in the languages themselves, for someone who does not read English.
          value={language === 'en-IN' ? 'हिन्दी, தமிழ், తెలుగు, বাংলা…' : LANGUAGES.find(l => l.code === language)!.name}
          onPress={() => router.push('/language')}
        />
        <Row icon="mic-outline" title="Coach's voice" value={ownVoice ? 'Your recording' : undefined} onPress={() => router.push('/coach-voice')} last />
      </Card>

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
        <Row icon="phone-portrait-outline" title="Devices" value="Where you are signed in" onPress={() => router.push('/devices')} />
        <Row icon="shield-checkmark-outline" title="Privacy policy" onPress={() => router.push('/privacy')} />
        <Row icon="document-text-outline" title="Terms and Conditions" onPress={() => router.push('/terms')} />
        <Row icon="log-out-outline" title="Sign out" onPress={signOut} last />
      </Card>

      {anyMocked && (
        <Card style={styles.group}>
          <Row icon="flask-outline" title="Reset demo data" onPress={onResetDemo} last />
        </Card>
      )}
      {anyMocked && (
        <T v="caption" color="textFaint" center>
          Demo mode: some data is stored on this device instead of the server.
        </T>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 4, marginBottom: 4, padding: 16, borderRadius: radius.lg },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  group: { paddingVertical: 4 },
  switch: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg },
  switchIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
