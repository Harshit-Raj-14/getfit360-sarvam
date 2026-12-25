import { Ionicons } from '@expo/vector-icons';
import { type BottomTabBarProps, Tabs } from 'expo-router/js-tabs';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthContext';
import { T } from '@/components/T';
import { useChatUnread } from '@/hooks/dietitian';
import { useMode } from '@/lib/mode';
import { useTheme } from '@/theme';

type Icon = keyof typeof Ionicons.glyphMap;

const TABS: Record<string, { label: string; icon: Icon; active: Icon }> = {
  index: { label: 'Clients', icon: 'people-outline', active: 'people' },
  plans: { label: 'Plans', icon: 'restaurant-outline', active: 'restaurant' },
  chats: { label: 'Chats', icon: 'chatbubbles-outline', active: 'chatbubbles' },
  me: { label: 'Me', icon: 'person-circle-outline', active: 'person-circle' },
};

/** The tab bar of a dietitian's practice: the same bar as everyone's, with her own tabs. */
function TabBar({ state, navigation }: BottomTabBarProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const unread = useChatUnread().data?.unread ?? 0;

  const tab = (name: string) => {
    const routeIndex = state.routes.findIndex(r => r.name === name);
    const route = state.routes[routeIndex];
    const meta = TABS[name];
    if (!route || !meta) return <View key={name} style={styles.tab} />;
    const focused = state.index === routeIndex;
    const badge = name === 'chats' ? unread : 0;
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={badge > 0 ? `${meta.label}. ${badge} unread` : meta.label}
        style={styles.tab}
        onPress={() => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
        }}
      >
        <View>
          <Ionicons name={focused ? meta.active : meta.icon} size={23} color={focused ? c.brand : c.textFaint} />
          {badge > 0 && (
            <View style={[styles.badge, { backgroundColor: c.danger, borderColor: c.elevated }]}>
              <T v="caption" num style={styles.badgeText}>
                {badge > 9 ? '9+' : badge}
              </T>
            </View>
          )}
        </View>
        <T v="caption" color={focused ? 'brand' : 'textFaint'}>
          {meta.label}
        </T>
      </Pressable>
    );
  };

  return (
    <View style={[styles.bar, { backgroundColor: c.elevated, borderTopColor: c.border, paddingBottom: Math.max(insets.bottom, 8) }]}>
      <View style={styles.inner}>
        {tab('index')}
        {tab('plans')}
        {tab('chats')}
        {tab('me')}
      </View>
    </View>
  );
}

export default function DietitianLayout() {
  const { status, user } = useAuth();
  const { mode } = useMode();
  const { c } = useTheme();
  // The root layout sends away anyone who is not a dietitian in dietitian mode; nothing is
  // drawn meanwhile, so no client's data is asked for.
  const signedIn = status === 'ready' || status === 'needsOnboarding';
  if (!signedIn || !user?.isDietitian || mode !== 'dietitian') return null;

  return (
    <Tabs tabBar={props => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.bg } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="plans" />
      <Tabs.Screen name="chats" />
      <Tabs.Screen name="me" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  inner: { flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: 560, alignSelf: 'center' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 48 },
  badge: {
    position: 'absolute',
    top: -6,
    right: -10,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#FFFFFF', fontWeight: '700', fontSize: 10, lineHeight: 13 },
});
