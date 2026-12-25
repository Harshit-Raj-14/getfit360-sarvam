import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { AppMode } from '@/api/dietitianTypes';
import { useAuth } from '@/auth/AuthContext';
import { Button, tap } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { greeting } from '@/lib/dates';
import { setMode, useMode } from '@/lib/mode';
import { type ColorName, radius, useTheme } from '@/theme';

type Icon = keyof typeof Ionicons.glyphMap;

const FACES: { mode: AppMode; title: string; hint: string; points: string[]; icon: Icon; tint: ColorName }[] = [
  {
    mode: 'dietitian',
    title: 'My practice',
    hint: 'Your clients, what they ate today, their plans and your chats with them.',
    points: ['Add and set up clients', 'See every diary live', 'Write plans and messages'],
    icon: 'people',
    tint: 'carbs',
  },
  {
    mode: 'self',
    title: 'My own tracking',
    hint: 'The app as everyone has it: your meals, water, weight and goals.',
    points: ['Log your own meals', 'Your goals and progress', 'Nothing from your practice'],
    icon: 'leaf',
    tint: 'brand',
  },
];

/**
 * The first page a dietitian sees after signing in: which face of the app to open. The choice
 * is remembered on this phone, and this page is come back to from either side to change it.
 */
export default function ChooseMode() {
  const { c } = useTheme();
  const { status, profile, signOut } = useAuth();
  const { mode } = useMode();
  const firstName = profile?.firstName?.trim().split(/\s+/)[0] || profile?.username;

  function choose(next: AppMode) {
    tap();
    setMode(next);
    // Whatever was open belongs to the face being left.
    if (router.canDismiss()) router.dismissAll();
    // Her own tracking starts with the questions about her, if she has not answered them yet.
    router.replace(next === 'dietitian' ? '/(dietitian)' : status === 'needsOnboarding' ? '/onboarding' : '/(tabs)');
  }

  return (
    <Screen>
      {/* <View style={styles.head}>
        <T v="small" color="textMuted">
          {greeting()}
          {firstName ? `, ${firstName}` : ''}
        </T>
        <T v="title">Where to today?</T>
        <T color="textMuted">Your account opens two ways. Pick one; you can switch at any time.</T>
      </View> */}

      {FACES.map(face => {
        const current = mode === face.mode;
        return (
          <Pressable
            key={face.mode}
            accessibilityRole="button"
            accessibilityLabel={`${face.title}. ${face.hint}`}
            onPress={() => choose(face.mode)}
            style={({ pressed }) => [
              styles.card,
              { backgroundColor: c.surface, borderColor: current ? c[face.tint] : 'transparent' },
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.cardTop}>
              <View style={[styles.icon, { backgroundColor: c.surfaceAlt }]}>
                <Ionicons name={face.icon} size={30} color={c[face.tint]} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="h2">{face.title}</T>
                {current && (
                  <T v="caption" color={face.tint}>
                    Open now
                  </T>
                )}
              </View>
              <View style={[styles.go, { backgroundColor: c[face.tint] }]}>
                <Ionicons name="arrow-forward" size={18} color={c.onBrand} />
              </View>
            </View>
            <T color="textMuted">{face.hint}</T>
            <View style={styles.points}>
              {face.points.map(point => (
                <View key={point} style={styles.point}>
                  <Ionicons name="checkmark-circle" size={16} color={c[face.tint]} />
                  <T v="small" style={{ flex: 1 }}>
                    {point}
                  </T>
                </View>
              ))}
            </View>
          </Pressable>
        );
      })}

      <Button title="Sign out" variant="ghost" small onPress={signOut} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { gap: 6, marginTop: 16, marginBottom: 4 },
  card: { borderRadius: radius.lg, borderWidth: 1.5, padding: 20, gap: 14 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.985 }] },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  icon: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  go: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  points: { gap: 8 },
  point: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
