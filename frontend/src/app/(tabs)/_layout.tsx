import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { type BottomTabBarProps, Tabs } from 'expo-router/js-tabs';
import React, { useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthContext';
import { AppHeader } from '@/components/AppHeader';
import { tap } from '@/components/Button';
import { T } from '@/components/T';
import { useDietitianMe } from '@/hooks/dietitian';
import { useAutoScanRunner } from '@/hooks/useAutoScanRunner';
import { useFeatures } from '@/hooks/queries';
import { draftStore } from '@/lib/draft';
import { useTheme } from '@/theme';

type Icon = keyof typeof Ionicons.glyphMap;

const TABS: Record<string, { label: string; icon: Icon; active: Icon }> = {
  index: { label: 'Today', icon: 'home-outline', active: 'home' },
  diary: { label: 'Diary', icon: 'book-outline', active: 'book' },
  community: { label: 'Community', icon: 'people-outline', active: 'people' },
  ratings: { label: 'Ratings', icon: 'star-outline', active: 'star' },
};

/** Space kept under the tabs, on top of the phone's own buttons or swipe bar, so they do not sit against them. */
const LIFT = 10;

function TabBar({ state, navigation }: BottomTabBarProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const features = useFeatures();

  const tab = (routeIndex: number) => {
    const route = state.routes[routeIndex];
    const meta = TABS[route.name];
    if (!meta) return null;
    // Switched off in the control panel: an empty slot keeps the other tabs where they were.
    if (route.name === 'ratings' && !features.food_ratings) return <View key={route.key} style={styles.tab} />;
    const focused = state.index === routeIndex;
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={meta.label}
        style={styles.tab}
        onPress={() => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
        }}
      >
        <Ionicons name={focused ? meta.active : meta.icon} size={23} color={focused ? c.brand : c.textFaint} />
        {/* The label is given the tab's whole width and centred in it. Sized to its own words,
            some Android phones measured it a letter short and drew "Toda". */}
        <T v="caption" color={focused ? 'brand' : 'textFaint'} center numberOfLines={1} style={styles.label}>
          {meta.label}
        </T>
      </Pressable>
    );
  };

  return (
    <View style={[styles.bar, { backgroundColor: c.elevated, borderTopColor: c.border, paddingBottom: insets.bottom + LIFT }]}>
      <View style={styles.inner}>
        {tab(0)}
        {tab(1)}
        <View style={styles.tab}>
          <AddButton />
        </View>
        {tab(2)}
        {tab(3)}
      </View>
    </View>
  );
}

/**
 * The way to log a meal, the app's main action, so it stands out from the tabs: raised on a
 * ring the colour of the bar, with a green glow. It stays still; it only gives a little
 * under the finger.
 */
function AddButton() {
  const { c } = useTheme();
  const [press] = useState(() => new Animated.Value(0));

  const pressTo = (to: number) => Animated.spring(press, { toValue: to, friction: 6, tension: 160, useNativeDriver: true }).start();

  return (
    <View style={styles.addWrap}>
      <Animated.View style={{ transform: [{ scale: press.interpolate({ inputRange: [0, 1], outputRange: [1, 0.92] }) }] }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Log a meal"
          onPressIn={() => pressTo(1)}
          onPressOut={() => pressTo(0)}
          onPress={() => {
            tap();
            draftStore.start();
            router.push('/log');
          }}
          // A green glow, the same on Android, iOS and the web (shadowColor is grey on Android).
          style={[styles.add, { backgroundColor: c.brand, borderColor: c.elevated, boxShadow: `0px 6px 16px ${c.brand}80` }]}
        >
          <Ionicons name="add" size={32} color={c.onBrand} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

/** Looks for meals in new camera photos while the app is open; see useAutoScanRunner. */
function AutoScan() {
  useAutoScanRunner();
  return null;
}

export default function TabsLayout() {
  const { status } = useAuth();
  const { c } = useTheme();
  // Asked for here, ahead of time, so the dietitian cards at the top of Profile and more are
  // there when it opens instead of appearing a moment later and pushing the page down.
  useDietitianMe(status === 'ready');
  // The root layout redirects anyone who is not fully signed in; render nothing meanwhile
  // so no data requests go out without a session.
  if (status !== 'ready') return null;

  return (
    // One header for the tabs, outside them: it does not move when the page scrolls or the tab changes.
    <View style={{ flex: 1 }}>
      <AppHeader />
      <AutoScan />
      {/* The page colour behind every tab, so the navigator's own grey never shows while one switches. */}
      <Tabs tabBar={props => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.bg } }}>
        <Tabs.Screen name="index" />
        <Tabs.Screen name="diary" />
        <Tabs.Screen name="community" />
        <Tabs.Screen name="ratings" />
      </Tabs>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  inner: { flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: 560, alignSelf: 'center' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 48 },
  label: { alignSelf: 'stretch', paddingHorizontal: 2 },
  addWrap: { marginTop: -26, alignItems: 'center', justifyContent: 'center' },
  // Raised on a ring the colour of the bar, with a green glow under it.
  add: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
