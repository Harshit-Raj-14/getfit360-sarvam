import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { radius, useTheme } from '@/theme';
import { tap } from './Button';
import { T } from './T';

// Google's own look for a sign-in button (developers.google.com/identity/branding-guidelines):
// its four-colour "G" on a plain surface with a thin outline, never recoloured. The colours
// below are Google's, for a light and a dark screen, so they are not taken from the app's theme.
const LIGHT = { fill: '#FFFFFF', pressed: '#F2F2F2', outline: '#747775', text: '#1F1F1F' };
const DARK = { fill: '#131314', pressed: '#2A2A2C', outline: '#8E918F', text: '#E3E3E3' };

function GoogleG({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </Svg>
  );
}

/** "Continue with Google", looking the way people know it. */
export function GoogleButton({ onPress, loading, disabled }: { onPress: () => void; loading?: boolean; disabled?: boolean }) {
  const { isDark } = useTheme();
  const look = isDark ? DARK : LIGHT;
  const inactive = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: pressed ? look.pressed : look.fill, borderColor: look.outline, opacity: disabled && !loading ? 0.5 : 1 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={look.text} />
      ) : (
        <>
          {/* The G keeps to the left edge; the words are centred across the whole button. */}
          <View style={styles.logo}>
            <GoogleG size={22} />
          </View>
          <T v="strong" center style={[styles.label, { color: look.text }]}>
            Continue with Google
          </T>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 54,
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    // Lifted a little off the page, so it reads as something to press.
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  logo: { position: 'absolute', left: 20 },
  label: { flex: 1, fontWeight: '500' },
});
