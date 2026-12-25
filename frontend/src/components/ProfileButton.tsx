import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAuth } from '@/auth/AuthContext';
import { useShareSummary } from '@/hooks/queries';
import { useTheme } from '@/theme';
import { tap } from './Button';
import { T } from './T';

/** The user's initial in a circle, at the top of each tab. Opens their profile, goals, plans and settings. */
export function ProfileButton() {
  const { c } = useTheme();
  const { profile } = useAuth();
  const initial = (profile?.firstName || profile?.username || 'You').charAt(0).toUpperCase();
  const summary = useShareSummary().data;
  // Reports someone shared that have not been opened, and dietitians waiting for an answer.
  const waiting = (summary?.unseen ?? 0) + (summary?.requests ?? 0);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={waiting > 0 ? `Profile. ${waiting} new shared ${waiting === 1 ? 'report' : 'reports'}` : 'Profile'}
      hitSlop={8}
      onPress={() => {
        tap();
        router.push('/more');
      }}
      style={({ pressed }) => [styles.avatar, { backgroundColor: c.brand, opacity: pressed ? 0.8 : 1 }]}
    >
      <T v="strong" style={{ color: c.onBrand }}>
        {initial}
      </T>
      {waiting > 0 && (
        <View style={[styles.badge, { backgroundColor: c.danger, borderColor: c.bg }]}>
          <T v="caption" num style={styles.badgeText}>
            {waiting > 9 ? '9+' : waiting}
          </T>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  avatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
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
});
