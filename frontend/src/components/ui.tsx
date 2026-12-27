import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  type StyleProp,
  StyleSheet,
  Switch,
  TextInput,
  type TextInputProps,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import { errorMessage, isNetworkError, isServerUnreachable } from '@/api/errors';
import { useOfflineStatus } from '@/lib/offline';
import { useTranslate } from '@/i18n';
import { font, radius, space, useTheme } from '@/theme';
import { AnimatedPressable, Button, tap, usePressScale } from './Button';
import { LostCartoon } from './LostCartoon';
import { SHAPES, Skeleton, type SkeletonShape } from './Skeletons';
import { T } from './T';

// ── Card ──

export function Card({
  children,
  style,
  onPress,
  padded = true,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  padded?: boolean;
}) {
  const { c } = useTheme();
  const press = usePressScale(0.98);
  const base = [{ backgroundColor: c.surface, borderRadius: radius.lg }, padded && { padding: space.lg + 2 }, style];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <AnimatedPressable onPress={onPress} onPressIn={press.onPressIn} onPressOut={press.onPressOut} style={[base, press.scale]}>
      {children}
    </AnimatedPressable>
  );
}

// ── Text field ──

// Browsers paint autofilled fields (and emails picked from their suggestions) yellow or blue.
// Holding back the background change keeps the field in the app's own colours. Android's
// version of this is turned off in plugins/withNoAutofillHighlight.js.
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  const style = document.createElement('style');
  style.textContent =
    'input:-webkit-autofill,input:-webkit-autofill:hover,input:-webkit-autofill:focus{' +
    '-webkit-text-fill-color:inherit;transition:background-color 9999999s 0s,color 9999999s 0s;}';
  document.head.appendChild(style);
}

interface FieldProps extends TextInputProps {
  label?: string;
  suffix?: string;
  error?: string | null;
}

export const Field = React.forwardRef<TextInput, FieldProps>(function Field({ label, suffix, error, style, ...rest }, ref) {
  const { c } = useTheme();
  const [focused, setFocused] = React.useState(false);
  const tr = useTranslate();
  return (
    <View style={{ gap: 6 }}>
      {label && (
        <T v="label" color="textMuted">
          {label}
        </T>
      )}
      <View
        style={[
          styles.field,
          { backgroundColor: c.surface, borderColor: error ? c.danger : focused ? c.brand : c.border },
          rest.multiline && { alignItems: 'flex-start' },
        ]}
      >
        <TextInput
          ref={ref}
          placeholderTextColor={c.textFaint}
          accessibilityLabel={label}
          {...rest}
          placeholder={rest.placeholder && tr(rest.placeholder)}
          onFocus={e => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={e => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[font, styles.input, { color: c.text }, rest.multiline && { minHeight: 96, textAlignVertical: 'top' }, style]}
        />
        {suffix && (
          <T v="small" color="textMuted">
            {suffix}
          </T>
        )}
      </View>
      {error && (
        <T v="caption" color="danger">
          {error}
        </T>
      )}
    </View>
  );
});

// ── Segmented control ──

export function Segmented<V extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: V; label: string }[];
  value: V;
  onChange: (v: V) => void;
}) {
  const { c } = useTheme();
  return (
    <View style={[styles.segmented, { backgroundColor: c.surfaceAlt }]} accessibilityRole="tablist">
      {options.map(o => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => {
              tap();
              onChange(o.value);
            }}
            style={[styles.segment, active && { backgroundColor: c.surface }]}
          >
            {/* One line always: a long label on a narrow phone, or with large text, shrinks rather than breaking mid-word. */}
            <T v="label" color={active ? 'text' : 'textMuted'} center numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={styles.segmentLabel}>
              {o.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

// ── Selectable row (single choice lists) ──

export function Choice({
  title,
  subtitle,
  icon,
  selected,
  onPress,
  badge,
  trailing,
}: {
  title: string;
  subtitle?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  selected: boolean;
  onPress: () => void;
  /** A short tag beside the title, e.g. "Recommended". */
  badge?: string;
  /** A picture at the right-hand end, in place of the tick. */
  trailing?: React.ReactNode;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={() => {
        tap();
        onPress();
      }}
      style={[
        styles.choice,
        { backgroundColor: selected ? c.brandSoft : c.surface, borderColor: selected ? c.brand : 'transparent' },
      ]}
    >
      {icon && <Ionicons name={icon} size={22} color={selected ? c.brand : c.textMuted} />}
      <View style={{ flex: 1 }}>
        {badge ? (
          <View style={styles.choiceTitle}>
            <T v="strong" style={{ flexShrink: 1 }}>
              {title}
            </T>
            <View style={[styles.badge, { backgroundColor: c.brand }]}>
              <T v="caption" style={{ color: c.onBrand }}>
                {badge}
              </T>
            </View>
          </View>
        ) : (
          // On its own the title gets the whole width of the row, so a long one wraps onto a
          // second line instead of losing its last word.
          <T v="strong">{title}</T>
        )}
        {subtitle && (
          <T v="small" color="textMuted">
            {subtitle}
          </T>
        )}
      </View>
      {trailing ?? (selected && <Ionicons name="checkmark-circle" size={22} color={c.brand} />)}
    </Pressable>
  );
}

// ── Settings-style row ──

export function Row({
  title,
  value,
  icon,
  onPress,
  danger,
  last,
}: {
  title: string;
  value?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress?: () => void;
  danger?: boolean;
  last?: boolean;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border },
        pressed && { opacity: 0.6 },
      ]}
    >
      {icon && <Ionicons name={icon} size={20} color={danger ? c.danger : c.textMuted} />}
      <T style={{ flex: 1 }} color={danger ? 'danger' : 'text'}>
        {title}
      </T>
      {value !== undefined && (
        <T v="small" color="textMuted" numberOfLines={1} style={{ maxWidth: '55%' }}>
          {value}
        </T>
      )}
      {onPress && !danger && <Ionicons name="chevron-forward" size={16} color={c.textFaint} />}
    </Pressable>
  );
}

// ── On/off row ──

export function ToggleRow({
  title,
  hint,
  value,
  onChange,
  last,
}: {
  title: string;
  hint?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  last?: boolean;
}) {
  const { c } = useTheme();
  return (
    // The whole row is the target, not only the small switch.
    <Pressable
      accessible={false}
      onPress={() => {
        tap();
        onChange(!value);
      }}
      style={[styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border }]}
    >
      <View style={{ flex: 1 }}>
        <T>{title}</T>
        {hint && (
          <T v="caption" color="textMuted">
            {hint}
          </T>
        )}
      </View>
      <Switch
        accessibilityLabel={title}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: c.brand, false: c.track }}
        thumbColor="#FFFFFF"
      />
    </Pressable>
  );
}

// ── Quantity stepper ──

export function Stepper({ value, onChange, step = 0.5 }: { value: number; onChange: (v: number) => void; step?: number }) {
  const { c } = useTheme();
  const button = (dir: 1 | -1) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={dir > 0 ? 'Increase quantity' : 'Decrease quantity'}
      hitSlop={8}
      disabled={dir < 0 && value <= step}
      onPress={() => {
        tap();
        onChange(Math.max(step, Math.round((value + dir * step) * 100) / 100));
      }}
      style={({ pressed }) => [
        styles.stepButton,
        { backgroundColor: c.surfaceAlt, opacity: dir < 0 && value <= step ? 0.4 : pressed ? 0.6 : 1 },
      ]}
    >
      <Ionicons name={dir > 0 ? 'add' : 'remove'} size={16} color={c.text} />
    </Pressable>
  );
  return (
    <View style={styles.stepper}>
      {button(-1)}
      <T v="label" num style={{ minWidth: 30, textAlign: 'center' }}>
        {value}
      </T>
      {button(1)}
    </View>
  );
}

// ── Progress bar ──

/** A thin bar filled to `value / max`. Past `max` it fills completely, in `overColor` when one is given. */
export function Bar({ value, max, color, overColor, height = 6 }: { value: number; max: number; color: string; overColor?: string; height?: number }) {
  const { c } = useTheme();
  const share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const over = max > 0 && value > max;
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: c.track, overflow: 'hidden' }}>
      <View style={{ width: `${share * 100}%`, height: '100%', borderRadius: height / 2, backgroundColor: over && overColor ? overColor : color }} />
    </View>
  );
}

// ── Loading / error / empty ──

/**
 * What a screen shows while its content loads: the page's shape in plain blocks, gently
 * pulsing, so the page does not jump when the data lands. Pick the `shape` nearest the page
 * (Skeletons.tsx), or draw a page's own in `children`.
 */
export function Loading({ shape = 'page', children }: { shape?: SkeletonShape; children?: React.ReactNode }) {
  const { online } = useOfflineStatus();
  // Nothing saved to show and no way to fetch it: say so, rather than pulse until the internet is back.
  if (!online) return <NoInternet />;
  const Shape = SHAPES[shape];
  return <Pulse>{children ?? <Shape />}</Pulse>;
}

/** One pulse for the whole skeleton, rather than one per block, so they breathe together. */
function Pulse({ children }: { children: React.ReactNode }) {
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const step = (toValue: number) => Animated.timing(pulse, { toValue, duration: 750, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([step(1), step(0)]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={{ gap: space.lg, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.55] }) }}
    >
      {children}
    </Animated.View>
  );
}

export { Skeleton };

/**
 * Screens lay their content out from the top, which leaves an error sitting high on an
 * otherwise empty page. This moves it down towards the middle of the screen.
 */
function useTowardsCentre(placed?: boolean) {
  const { height } = useWindowDimensions();
  return placed ? null : { marginTop: Math.round(height * 0.12) };
}

/** No connection on the phone. Screens come back by themselves when it returns, so a retry is optional. */
function NoInternet({ onRetry, placed }: { onRetry?: () => void; placed?: boolean }) {
  const down = useTowardsCentre(placed);
  return (
    <View style={[styles.state, down]}>
      <LostCartoon offline />
      <T v="h2" center>
        We are nothing without your internet
      </T>
      <T center color="textMuted">
        Turn on Wi-Fi or mobile data and we will pick up right where you left off.
      </T>
      {onRetry && <Button title="Try again" icon="refresh" small onPress={onRetry} style={{ marginTop: 4 }} />}
    </View>
  );
}

/** What a screen shows in place of its content when that could not be loaded. */
export function ErrorState({
  error,
  onRetry,
  placed,
}: {
  error: unknown;
  onRetry?: () => void;
  /** The parent already puts it where it should be, so it is not moved down the page. */
  placed?: boolean;
}) {
  const { online } = useOfflineStatus();
  const down = useTowardsCentre(placed);
  if (!online || isNetworkError(error)) return <NoInternet onRetry={onRetry} placed={placed} />;
  return (
    <View style={[styles.state, down]}>
      <LostCartoon />
      <T v="h2" center>
        {isServerUnreachable(error) ? 'We lost our server for a moment' : "We couldn't load this"}
      </T>
      <T center color="textMuted">
        {errorMessage(error)}
      </T>
      {onRetry && <Button title="Try again" icon="refresh" small onPress={onRetry} style={{ marginTop: 4 }} />}
      <T v="caption" center color="textFaint" style={{ marginTop: 14 }}>
        {onRetry ? 'Still stuck? Close the app and open it again.' : 'Close the app and open it again.'}
      </T>
    </View>
  );
}

export function Empty({
  icon,
  title,
  hint,
  action,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  const { c } = useTheme();
  return (
    <View style={styles.state}>
      <View style={[styles.emptyIcon, { backgroundColor: c.brandSoft }]}>
        <Ionicons name={icon} size={26} color={c.brand} />
      </View>
      <T v="strong" center>
        {title}
      </T>
      {hint && (
        <T v="small" color="textMuted" center>
          {hint}
        </T>
      )}
      {action}
    </View>
  );
}

export function InlineError({ error }: { error: unknown }) {
  const { c } = useTheme();
  if (!error) return null;
  return (
    <View style={[styles.inlineError, { backgroundColor: c.dangerSoft }]} accessibilityRole="alert">
      <Ionicons name="alert-circle" size={18} color={c.danger} />
      <T v="small" color="danger" style={{ flex: 1 }}>
        {typeof error === 'string' ? error : errorMessage(error)}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    gap: 8,
  },
  // The wrapper's border shows focus, so the browser's own outline is switched off on web.
  input: { flex: 1, fontSize: 16, paddingVertical: 14, minHeight: 52, outlineStyle: 'none' } as any,
  segmented: { flexDirection: 'row', borderRadius: radius.pill, padding: 4 },
  segment: { flex: 1, minHeight: 38, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  segmentLabel: { alignSelf: 'stretch' },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  choiceTitle: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  badge: { paddingHorizontal: 8, height: 20, borderRadius: 10, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingVertical: 12 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepButton: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  state: { alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 40, paddingHorizontal: 24 },
  emptyIcon: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  inlineError: { flexDirection: 'row', gap: 8, alignItems: 'center', padding: 12, borderRadius: radius.sm },
});
