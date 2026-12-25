import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useToast } from '@/lib/toast';
import { useTheme } from '@/theme';
import { T } from './T';

/** Shows the current confirmation message at the top of the app. Mounted once, in the root layout. */
export function Toast() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const message = useToast();
  const [opacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!message) return;
    opacity.setValue(0);
    Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }).start();
  }, [message, opacity]);

  if (!message) return null;

  return (
    <View pointerEvents="none" style={[styles.wrap, { top: insets.top + 10 }]} accessibilityRole="alert">
      <Animated.View style={[styles.pill, { backgroundColor: c.text, opacity }]}>
        <Ionicons name="checkmark-circle" size={17} color={c.brandSoft} />
        <T v="label" color="bg" numberOfLines={2} style={{ flexShrink: 1 }}>
          {message.text}
        </T>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, minHeight: 40, paddingVertical: 8, borderRadius: 20, maxWidth: 420 },
});
