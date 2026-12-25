import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useState } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, type StyleProp, StyleSheet, type ViewStyle } from 'react-native';
import { radius, useTheme } from '@/theme';
import { T } from './T';

export function tap() {
  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
}

export const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * A press that gives a little under the finger and springs back, like the add button in the
 * tab bar. Spread the handlers on an AnimatedPressable and add `scale` to its style.
 */
export function usePressScale(depth = 0.97) {
  const [press] = useState(() => new Animated.Value(0));
  const to = (toValue: number) => Animated.spring(press, { toValue, friction: 6, tension: 160, useNativeDriver: true }).start();
  return {
    onPressIn: () => to(1),
    onPressOut: () => to(0),
    scale: { transform: [{ scale: press.interpolate({ inputRange: [0, 1], outputRange: [1, depth] }) }] },
  };
}

interface Props {
  title: string;
  onPress: () => void;
  /** As the finger goes down, before it lifts: for something that must not wait for the tap to finish, like a sound. */
  onPressIn?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Button({ title, onPress, onPressIn, variant = 'primary', icon, loading, disabled, small, style }: Props) {
  const { c } = useTheme();
  const bg = { primary: c.brand, secondary: c.surfaceAlt, ghost: 'transparent', danger: c.dangerSoft }[variant];
  const fg = { primary: c.onBrand, secondary: c.text, ghost: c.brand, danger: c.danger }[variant];
  const inactive = disabled || loading;
  const press = usePressScale();

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPressIn={() => {
        press.onPressIn();
        onPressIn?.();
      }}
      onPressOut={press.onPressOut}
      onPress={() => {
        tap();
        onPress();
      }}
      style={[styles.base, small && styles.small, { backgroundColor: bg, opacity: disabled ? 0.45 : 1 }, press.scale, style]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {/* Android can measure bold text a little short and then drop its last word ("Add activity"
              shown as "Add"). So the title is not sized to its own words: it takes the width of the
              button and centres itself, with the icon as part of the same line. */}
          <T v={small ? 'label' : 'strong'} center textBreakStrategy="simple" style={[styles.title, { color: fg }]}>
            {icon && <Ionicons name={icon} size={small ? 16 : 19} color={fg} />}
            {icon ? '  ' : ''}
            {title}
          </T>
        </>
      )}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 54,
    borderRadius: radius.pill,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  small: { minHeight: 38, paddingHorizontal: 16 },
  title: { flexGrow: 1, flexShrink: 1 },
});
