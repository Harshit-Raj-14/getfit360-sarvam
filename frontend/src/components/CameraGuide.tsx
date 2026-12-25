import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Modal, Pressable, type StyleProp, StyleSheet, type TextStyle, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, useTheme } from '@/theme';
import { Button } from './Button';
import { T } from './T';

// The pictures are drawn over a table top, so they keep the same colours in light and dark themes.
const TABLE = '#EED9BC';
const TABLE_DARK = '#E2C8A4';
const GOOD = '#1E8A5A';
const BAD = '#C8402F';
const WHITE = '#FFFFFF';

interface Tip {
  title: string;
  hint: string;
  /** What to do. */
  good: React.ReactNode;
  /** What not to do; a tip without one shows only the good picture, taller. */
  bad?: React.ReactNode;
}

const TIPS: Tip[] = [
  {
    title: 'Fit the whole meal in',
    hint: 'Plate, sides and drink, all in one photo',
    good: (
      <Spread>
        <Food size={58}>🍛</Food>
        <Food size={40}>🫓</Food>
        <Food size={40}>🥗</Food>
        <Food size={40}>🥤</Food>
      </Spread>
    ),
    bad: (
      // Too close: the plate fills the picture and the rest is cut off at the edges.
      <View style={StyleSheet.absoluteFill}>
        <Food size={150} style={{ position: 'absolute', left: -10, top: -18 }}>
          🍛
        </Food>
        <Food size={56} style={{ position: 'absolute', right: -26, bottom: 6 }}>
          🫓
        </Food>
      </View>
    ),
  },
  {
    title: 'Keep every item in view',
    hint: 'Spread out rotis, open a sandwich or wrap',
    good: (
      <Spread>
        <Food size={44}>🫓</Food>
        <Food size={44}>🫓</Food>
        <Food size={44}>🫓</Food>
        <Food size={44}>🥗</Food>
      </Spread>
    ),
    bad: (
      // Stacked: three rotis that look like one.
      <Spread>
        <View style={{ flexDirection: 'row' }}>
          <Food size={56}>🫓</Food>
          <Food size={56} style={{ marginLeft: -50 }}>
            🫓
          </Food>
          <Food size={56} style={{ marginLeft: -50 }}>
            🫓
          </Food>
        </View>
      </Spread>
    ),
  },
  {
    title: 'Shoot from a slight angle',
    hint: 'A side view shows how much is on the plate',
    good: <Angle tilted />,
    bad: <Angle />,
  },
  {
    title: 'Good light, steady hands',
    hint: 'Near a window or a bright lamp, no flash',
    good: (
      <Spread>
        <Food size={30} style={{ position: 'absolute', top: 10, left: 18 }}>
          ☀️
        </Food>
        <Food size={74}>🍛</Food>
      </Spread>
    ),
    bad: (
      <Spread>
        <Food size={74} style={{ opacity: 0.55 }}>
          🍛
        </Food>
        {/* Too dark to see what is on the plate. */}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(20,16,10,0.55)' }]} />
        <Food size={26} style={{ position: 'absolute', top: 10, left: 18 }}>
          🌙
        </Food>
      </Spread>
    ),
  },
  {
    title: 'Packed food? Scan it',
    hint: 'Switch to Barcode at the top of the camera. No barcode? Snap the front, with the name showing',
    good: <Barcode />,
  },
];

/** The round "i" at the top of the log screen: opens the tips for a good meal photo. */
export function CameraGuideButton() {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Tips for a good meal photo"
        hitSlop={12}
        onPress={() => setOpen(true)}
        style={({ pressed }) => pressed && { opacity: 0.6 }}
      >
        <Ionicons name="information-circle-outline" size={24} color={c.brand} />
      </Pressable>
      {open && <CameraGuide onClose={() => setOpen(false)} />}
    </>
  );
}

/** The tips for a good meal photo, one at a time, each with what to do and what not to do. */
export function CameraGuide({ onClose }: { onClose: () => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const tip = TIPS[step];
  const last = step === TIPS.length - 1;

  return (
    <Modal visible animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={[styles.page, { backgroundColor: c.bg, paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom, 16) }]}>
        <View style={styles.top}>
          <View style={styles.progress}>
            {TIPS.map((t, i) => (
              <View key={t.title} style={[styles.segment, { backgroundColor: i <= step ? c.brand : c.border }]} />
            ))}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close the tips" hitSlop={12} onPress={onClose} style={styles.close}>
            <Ionicons name="close" size={24} color={c.textMuted} />
          </Pressable>
        </View>

        <T v="caption" color="textMuted" center style={styles.kicker}>
          TIPS FOR A GOOD MEAL PHOTO · {step + 1} OF {TIPS.length}
        </T>
        <T v="title" color="brand" center>
          {tip.title}
        </T>
        <T color="textMuted" center style={styles.hint}>
          {tip.hint}
        </T>

        <View style={styles.pictures}>
          <Panel good tall={!tip.bad} color={TABLE}>
            {tip.good}
          </Panel>
          {tip.bad && (
            <Panel color={TABLE_DARK}>
              {tip.bad}
            </Panel>
          )}
        </View>

        <View style={styles.buttons}>
          <Button title={last ? 'Got it' : 'Next'} onPress={() => (last ? onClose() : setStep(step + 1))} />
          <Button title="Back" variant="secondary" disabled={step === 0} onPress={() => setStep(step - 1)} />
        </View>
      </View>
    </Modal>
  );
}

/** One picture, with a tick or a cross in its corner. */
function Panel({ good, tall, color, children }: { good?: boolean; tall?: boolean; color: string; children: React.ReactNode }) {
  return (
    <View
      accessible
      accessibilityLabel={good ? 'Do this' : 'Not this'}
      style={[styles.panel, { backgroundColor: color }, tall && styles.panelTall]}
    >
      {children}
      <View style={[styles.badge, { borderColor: good ? GOOD : BAD }]}>
        <Ionicons name={good ? 'checkmark' : 'close'} size={20} color={good ? GOOD : BAD} />
      </View>
    </View>
  );
}

/** Things laid out across the middle of a picture. */
function Spread({ children }: { children: React.ReactNode }) {
  return <View style={styles.spread}>{children}</View>;
}

/** A food drawn as its emoji, at a size. */
function Food({ size, style, children }: { size: number; style?: StyleProp<TextStyle>; children: string }) {
  return <T style={[{ fontSize: size, lineHeight: Math.round(size * 1.2) }, style]}>{children}</T>;
}

/** A phone over a plate: tilted to one side, or flat above it. */
function Angle({ tilted }: { tilted?: boolean }) {
  return (
    <View style={styles.angle}>
      <View style={{ transform: [{ rotate: tilted ? '-40deg' : '0deg' }], marginLeft: tilted ? -90 : 0 }}>
        <Ionicons name="phone-portrait-outline" size={44} color="#3A2A18" />
      </View>
      <Ionicons
        name="arrow-down"
        size={22}
        color="#3A2A18"
        style={{ transform: [{ rotate: tilted ? '-40deg' : '0deg' }], marginLeft: tilted ? -40 : 0, marginVertical: 2 }}
      />
      <Food size={58}>🍛</Food>
    </View>
  );
}

/** The camera in barcode mode, lined up on a pack. */
function Barcode() {
  return (
    <View style={styles.barcodeWrap}>
      <View style={styles.chip}>
        <Ionicons name="barcode-outline" size={14} color="#14201B" />
        <T v="caption" style={{ color: '#14201B' }}>
          Barcode
        </T>
      </View>
      <View style={styles.frame}>
        {(['tl', 'tr', 'bl', 'br'] as const).map(corner => (
          <View key={corner} style={[styles.corner, CORNERS[corner]]} />
        ))}
        <Ionicons name="barcode" size={110} color="#14201B" />
      </View>
      <Food size={34}>📦</Food>
    </View>
  );
}

const CORNERS = {
  tl: { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 10 },
  tr: { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 10 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 10 },
  br: { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 10 },
};

const styles = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 20, gap: 6 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 32 },
  progress: { flexDirection: 'row', gap: 6 },
  segment: { width: 40, height: 4, borderRadius: 2 },
  close: { position: 'absolute', right: 0 },
  kicker: { marginTop: 10, letterSpacing: 0.6 },
  hint: { marginBottom: 14 },
  pictures: { flex: 1, gap: 2, borderRadius: radius.lg, overflow: 'hidden', maxHeight: 460 },
  panel: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  panelTall: { flex: 2 },
  badge: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    backgroundColor: WHITE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spread: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  angle: { alignItems: 'center' },
  barcodeWrap: { alignItems: 'center', gap: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 28, borderRadius: 14, backgroundColor: WHITE },
  frame: { width: 190, height: 130, alignItems: 'center', justifyContent: 'center' },
  corner: { position: 'absolute', width: 26, height: 26, borderColor: WHITE },
  buttons: { gap: 10, marginTop: 16 },
});
