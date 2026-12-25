import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Ring } from '@/components/Ring';
import { T } from '@/components/T';
import { VERDICTS } from '@/lib/ratingView';
import { radius, useTheme } from '@/theme';

// A short film of the app at work, played on a loop above the sign-in buttons: snap a plate,
// get its grade, say a meal out loud, then see the whole day. Every act is drawn here, not a
// screenshot, so it stays sharp and follows light and dark.

type ActKey = 'snap' | 'rate' | 'speak' | 'day';

const ACTS: { key: ActKey; ms: number; caption: string }[] = [
  { key: 'snap', ms: 4800, caption: 'Snap your plate, we find every item' },
  { key: 'rate', ms: 4200, caption: 'Calories, macros and a health grade' },
  { key: 'speak', ms: 4600, caption: 'Or just say what you ate' },
  { key: 'day', ms: 5200, caption: 'Your day and your dietitian, together' },
];

/** Every act is laid out on this canvas, then scaled to whatever room the screen leaves. */
const CANVAS = { w: 320, h: 300 };
/** How far the background glow reaches past the stage, more than it ever drifts. */
const GLOW_BLEED = 32;
/** How long an act takes to fade out before the next one comes in. */
const EXIT_MS = 380;

// ── Small motion helpers ──

/** 0 → 1 after `delay`, with a little bounce, for things that pop in. */
function useAppear(delay: number, spring = true) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.sequence([
      Animated.delay(delay),
      spring
        ? Animated.spring(v, { toValue: 1, friction: 6, tension: 90, useNativeDriver: true })
        : Animated.timing(v, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]);
    run.start();
    return () => run.stop();
  }, [v, delay, spring]);
  return v;
}

/** Fades and grows in from `from` of its size. */
function pop(v: Animated.Value, from = 0.6) {
  return {
    opacity: v.interpolate({ inputRange: [0, 0.5], outputRange: [0, 1], extrapolate: 'clamp' }),
    transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [from, 1] }) }],
  };
}

/** Fades in while sliding `dx`, `dy` points into place. */
function slide(v: Animated.Value, dx: number, dy: number) {
  return {
    opacity: v.interpolate({ inputRange: [0, 0.6], outputRange: [0, 1], extrapolate: 'clamp' }),
    transform: [
      { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [dx, 0] }) },
      { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [dy, 0] }) },
    ],
  };
}

/** Counts from 0 to `target` after `delay`, slowing as it lands. */
function useCountUp(target: number, ms = 900, delay = 0) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    const start = Date.now() + delay;
    let frame: number;
    const step = () => {
      const t = Math.min(1, Math.max(0, (Date.now() - start) / ms));
      setValue(target * (1 - Math.pow(1 - t, 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, ms, delay]);
  return value;
}

/** False until `delay` has passed, then true. */
function useAfter(delay: number) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDone(true), delay);
    return () => clearTimeout(timer);
  }, [delay]);
  return done;
}

/** Brings an act in, then takes it out just before its time is up. */
function ActFrame({ ms, children }: { ms: number; children: React.ReactNode }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 340, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.delay(ms - 340 - EXIT_MS),
      Animated.timing(v, { toValue: 2, duration: EXIT_MS, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
    ]);
    run.start();
    return () => run.stop();
  }, [v, ms]);
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        {
          opacity: v.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 0] }),
          transform: [
            { translateY: v.interpolate({ inputRange: [0, 1, 2], outputRange: [14, 0, -10] }) },
            { scale: v.interpolate({ inputRange: [0, 1, 2], outputRange: [0.97, 1, 0.98] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

// ── The film ──

/**
 * `stageHeight`: how tall the animation's box is, in points. Left out, the box takes all the
 * room the screen leaves it. Either way it shrinks when space runs short (the keyboard), and
 * the scenes inside scale to fit.
 */
export function LiveDemo({ stageHeight }: { stageHeight?: number } = {}) {
  const { c } = useTheme();
  const [act, setAct] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [still, setStill] = useState(false);
  const [bar] = useState(() => new Animated.Value(0));
  const { key, ms, caption } = ACTS[act];

  // People who have asked their phone for less motion get the same acts, at a calmer pace.
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setStill).catch(() => {});
  }, []);
  const length = still ? ms * 1.6 : ms;

  // Moves on when the act is over. A tap skips ahead, which restarts the wait.
  useEffect(() => {
    bar.setValue(0);
    const run = Animated.timing(bar, { toValue: 1, duration: length, easing: Easing.linear, useNativeDriver: false });
    run.start();
    const timer = setTimeout(() => setAct(a => (a + 1) % ACTS.length), length);
    return () => {
      run.stop();
      clearTimeout(timer);
    };
  }, [act, length, bar]);

  // Height sets the size; the canvas then widens to fill the stage, so a short, wide stage
  // gets roomy acts rather than a small picture with empty sides.
  const scale = size.w && size.h ? Math.min(size.w / CANVAS.w, size.h / CANVAS.h, 1.25) : 0;
  const canvasWidth = scale ? Math.min(size.w / scale, CANVAS.w * 1.4) : CANVAS.w;

  return (
    <View style={[styles.root, stageHeight === undefined ? styles.fillRoom : styles.fixedRoom]}>
      <Pressable
        style={[styles.stage, stageHeight === undefined ? styles.fillRoom : [styles.fixedRoom, { height: stageHeight }], { backgroundColor: c.surface, borderColor: c.border }]}
        onLayout={e => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        onPress={() => setAct(a => (a + 1) % ACTS.length)}
        accessibilityRole="button"
        accessibilityLabel={`${caption}. Tap for the next one.`}
      >
        <Glow />
        {scale > 0 && (
          <View style={[styles.canvas, { width: canvasWidth, transform: [{ scale }] }]}>
            <ActFrame key={act} ms={length}>
              {key === 'snap' && <Snap />}
              {key === 'rate' && <Rate />}
              {key === 'speak' && <Speak />}
              {key === 'day' && <Day />}
            </ActFrame>
          </View>
        )}
      </Pressable>

      <Caption key={act} text={caption} />

      {/* One bar per act, the current one filling up like a story. */}
      <View style={styles.bars}>
        {ACTS.map((a, i) => (
          <View key={a.key} style={[styles.bar, { backgroundColor: c.track }]}>
            {i < act && <View style={[StyleSheet.absoluteFill, { backgroundColor: c.brand }]} />}
            {i === act && (
              <Animated.View
                style={{
                  height: '100%',
                  backgroundColor: c.brand,
                  width: bar.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
                }}
              />
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

function Caption({ text }: { text: string }) {
  const v = useAppear(120, false);
  return (
    <Animated.View style={slide(v, 0, 8)}>
      <T v="strong" center numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={styles.caption}>
        {text}
      </T>
    </Animated.View>
  );
}

/** Two soft pools of colour drifting slowly behind the acts. */
function Glow() {
  const { c, isDark } = useTheme();
  const [drift] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, { toValue: 1, duration: 6000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(drift, { toValue: 0, duration: 6000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    run.start();
    return () => run.stop();
  }, [drift]);
  const strength = isDark ? 0.22 : 0.16;
  return (
    <Animated.View
      style={[
        // Larger than the stage on every side, so drifting never shows where it ends.
        styles.glow,
        {
          pointerEvents: 'none',
          transform: [
            { translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [-18, 18] }) },
            { translateY: drift.interpolate({ inputRange: [0, 1], outputRange: [10, -10] }) },
          ],
        },
      ]}
    >
      <Svg width="100%" height="100%">
        <Defs>
          {/* An even green wash over the whole box, so no edge is left plain. */}
          <LinearGradient id="wash" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={c.brand} stopOpacity={strength * 0.75} />
            <Stop offset="1" stopColor={c.brand} stopOpacity={strength * 0.4} />
          </LinearGradient>
          <RadialGradient id="g1" cx="20%" cy="15%" r="65%">
            <Stop offset="0" stopColor={c.brand} stopOpacity={strength} />
            <Stop offset="1" stopColor={c.brand} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="g2" cx="85%" cy="90%" r="60%">
            <Stop offset="0" stopColor={c.carbs} stopOpacity={strength} />
            <Stop offset="1" stopColor={c.carbs} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#wash)" />
        <Rect x="-10%" y="-10%" width="120%" height="120%" fill="url(#g1)" />
        <Rect x="-10%" y="-10%" width="120%" height="120%" fill="url(#g2)" />
      </Svg>
    </Animated.View>
  );
}

/** A rounded label, the building block most acts use. */
function Chip({ children, tint, style }: { children: React.ReactNode; tint?: string; style?: object }) {
  const { c } = useTheme();
  return (
    <View style={[styles.chip, { backgroundColor: tint ?? c.surface, borderColor: c.border, shadowColor: c.text }, style]}>
      {children}
    </View>
  );
}

// ── Act 1: snap a plate, every item is found ──

// Laid out on its own 320 x 300 box, centred in the canvas, so the callouts line up exactly.
const SNAP = { w: 320, h: 300 };
const PLATE = 150;
const PLATE_LEFT = (SNAP.w - PLATE) / 2;
const PLATE_TOP = 54;
const CENTER = { x: SNAP.w / 2, y: PLATE_TOP + PLATE / 2 };
/** Each item sits in the plate's well; its name is a callout above or below the plate, with a line to it. */
const FOODS = [
  { emoji: '🥚', name: 'Boiled egg', kcal: 78, dx: -26, dy: -24, tag: { x: 84, y: 20 } },
  { emoji: '🍗', name: 'Grilled chicken', kcal: 220, dx: 27, dy: -22, tag: { x: 232, y: 20 } },
  { emoji: '🍚', name: 'Jeera rice', kcal: 210, dx: -26, dy: 25, tag: { x: 84, y: 240 } },
  { emoji: '🥗', name: 'Salad', kcal: 60, dx: 27, dy: 26, tag: { x: 232, y: 240 } },
];
const FOOD_SIZE = 34;
const TAG_HALF_HEIGHT = 13;

function Snap() {
  const { c } = useTheme();
  const plate = useAppear(0);
  const frame = useAppear(450);
  const found = useAfter(2350);
  const [scan] = useState(() => new Animated.Value(0));
  const [scanOn] = useState(() => new Animated.Value(0));
  const [flash] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const sweep = (to: number) => Animated.timing(scan, { toValue: to, duration: 620, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    const run = Animated.parallel([
      Animated.sequence([Animated.delay(800), sweep(1), sweep(0), sweep(1)]),
      Animated.sequence([
        Animated.delay(760),
        Animated.timing(scanOn, { toValue: 1, duration: 140, useNativeDriver: true }),
        Animated.delay(1700),
        Animated.timing(scanOn, { toValue: 0, duration: 220, useNativeDriver: true }),
      ]),
      Animated.sequence([
        Animated.delay(650),
        Animated.timing(flash, { toValue: 1, duration: 90, useNativeDriver: true }),
        Animated.timing(flash, { toValue: 0, duration: 320, useNativeDriver: true }),
      ]),
    ]);
    run.start();
    return () => run.stop();
  }, [scan, scanOn, flash]);

  const box = PLATE + 28;
  const total = FOODS.reduce((sum, f) => sum + f.kcal, 0);

  return (
    <View style={styles.snap}>
      <Animated.View style={[styles.plateBox, pop(plate, 0.7)]}>
        {/* The plate: a rim and a well, with everything on it kept inside the well. */}
        <View style={[styles.plate, { backgroundColor: c.surface, borderColor: c.border, shadowColor: c.text }]}>
          <View style={[styles.well, { backgroundColor: c.surfaceAlt }]} />
        </View>
        {FOODS.map(f => (
          <View key={f.name} style={[styles.food, { left: PLATE / 2 + f.dx - FOOD_SIZE / 2, top: PLATE / 2 + f.dy - FOOD_SIZE / 2 }]}>
            <T style={styles.foodEmoji}>{f.emoji}</T>
          </View>
        ))}

        {/* The scanner, clipped to the plate so its glow keeps the plate's round edge. */}
        <View style={styles.plateClip}>
          <Animated.View
            style={[
              styles.scan,
              {
                opacity: scanOn,
                transform: [{ translateY: scan.interpolate({ inputRange: [0, 1], outputRange: [0, PLATE - 24] }) }],
              },
            ]}
          >
            <View style={[styles.scanGlow, { backgroundColor: c.brand }]} />
            <View style={[styles.scanLine, { backgroundColor: c.brand }]} />
          </Animated.View>
          <Animated.View style={[styles.flash, { opacity: flash }]} />
        </View>
      </Animated.View>

      {/* Viewfinder corners that close in on the plate. */}
      <Animated.View
        style={[
          styles.finder,
          { left: CENTER.x - box / 2, top: CENTER.y - box / 2, width: box, height: box },
          {
            opacity: frame.interpolate({ inputRange: [0, 0.5], outputRange: [0, 1], extrapolate: 'clamp' }),
            transform: [{ scale: frame.interpolate({ inputRange: [0, 1], outputRange: [1.25, 1] }) }],
          },
        ]}
      >
        {(['tl', 'tr', 'bl', 'br'] as const).map(k => (
          <Corner key={k} at={k} color={c.brand} hide={found} />
        ))}
      </Animated.View>

      {/* What was found: a callout for each item, clear of the food, with a line to it. */}
      {found && FOODS.map((f, i) => <FoodTag key={f.name} food={f} delay={i * 160} />)}

      <View style={styles.status}>
        <Chip tint={found ? c.brand : undefined}>
          <T v="label" style={{ color: found ? c.onBrand : c.textMuted }}>
            {found ? `✓  4 items found · ${total} kcal` : 'Scanning your plate…'}
          </T>
        </Chip>
      </View>
    </View>
  );
}

function Corner({ at, color, hide }: { at: 'tl' | 'tr' | 'bl' | 'br'; color: string; hide: boolean }) {
  const [v] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!hide) return;
    const run = Animated.timing(v, { toValue: 0, duration: 260, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [hide, v]);
  const top = at[0] === 't';
  const left = at[1] === 'l';
  return (
    <Animated.View
      style={[
        styles.corner,
        { borderColor: color, opacity: v },
        top ? { top: 0, borderTopWidth: 3 } : { bottom: 0, borderBottomWidth: 3 },
        left ? { left: 0, borderLeftWidth: 3 } : { right: 0, borderRightWidth: 3 },
        top && left && { borderTopLeftRadius: 14 },
        top && !left && { borderTopRightRadius: 14 },
        !top && left && { borderBottomLeftRadius: 14 },
        !top && !left && { borderBottomRightRadius: 14 },
      ]}
    />
  );
}

function FoodTag({ food, delay }: { food: (typeof FOODS)[number]; delay: number }) {
  const { c } = useTheme();
  const v = useAppear(delay);
  // The line runs from the callout's edge to a dot just beside the item, so it never covers it.
  const item = { x: CENTER.x + food.dx, y: CENTER.y + food.dy };
  const fromY = food.tag.y + (food.tag.y < item.y ? TAG_HALF_HEIGHT : -TAG_HALF_HEIGHT);
  const dx = food.tag.x - item.x;
  const dy = fromY - item.y;
  const len = Math.hypot(dx, dy);
  const dot = { x: item.x + (dx / len) * (FOOD_SIZE / 2 + 2), y: item.y + (dy / len) * (FOOD_SIZE / 2 + 2) };
  return (
    <>
      <Animated.View
        style={[StyleSheet.absoluteFill, styles.noTouch, { opacity: v.interpolate({ inputRange: [0, 0.6], outputRange: [0, 1], extrapolate: 'clamp' }) }]}
      >
        <Svg width={SNAP.w} height={SNAP.h}>
          <Line x1={food.tag.x} y1={fromY} x2={dot.x} y2={dot.y} stroke={c.brand} strokeWidth={1.5} strokeOpacity={0.6} />
          <Circle cx={dot.x} cy={dot.y} r={3.5} fill={c.brand} stroke={c.surface} strokeWidth={1.5} />
        </Svg>
      </Animated.View>
      <Animated.View style={[styles.tagAnchor, { left: food.tag.x - 80, top: food.tag.y - TAG_HALF_HEIGHT }, pop(v, 0.4)]}>
        <Chip>
          <T v="caption" numberOfLines={1}>
            {food.name}
          </T>
          <T v="caption" color="textFaint" num>
            {food.kcal}
          </T>
        </Chip>
      </Animated.View>
    </>
  );
}

// ── Act 2: the meal's numbers and its grade ──

function Rate() {
  const { c } = useTheme();
  const head = useAppear(0, false);
  const stamp = useAppear(1500);
  const why = useAppear(1950, false);
  const kcal = useCountUp(568, 1100, 250);

  const macros = [
    { label: 'Protein', value: 46, unit: 'g', color: c.protein, delay: 350 },
    { label: 'Carbs', value: 58, unit: 'g', color: c.carbs, delay: 450 },
    { label: 'Fat', value: 16, unit: 'g', color: c.fat, delay: 550 },
  ];

  return (
    <View style={[styles.fill, styles.padded]}>
      <Animated.View style={[styles.row, slide(head, 0, 12)]}>
        <View style={[styles.thumb, { backgroundColor: c.surfaceAlt, borderColor: c.border }]}>
          <T style={styles.thumbFood}>🍗</T>
          <T style={[styles.thumbFood, styles.thumbSide]}>🥗</T>
        </View>
        <View style={styles.grow}>
          <T v="h2" numberOfLines={1}>
            Chicken rice bowl
          </T>
          <T v="small" color="textMuted">
            Lunch · 1 bowl
          </T>
        </View>
      </Animated.View>

      <View style={styles.kcalRow}>
        <T v="display" num style={{ color: c.calories }}>
          {Math.round(kcal)}
        </T>
        <T v="label" color="textMuted" style={styles.kcalUnit}>
          kcal
        </T>
      </View>

      <View style={styles.macros}>
        {macros.map(m => (
          <Macro key={m.label} {...m} />
        ))}
      </View>

      <View style={styles.row}>
        <Animated.View style={[styles.grade, { backgroundColor: c.gradeA, shadowColor: c.gradeA }, pop(stamp, 1.8)]}>
          <T v="title" style={{ color: c.onGrade }}>
            A
          </T>
        </Animated.View>
        <Animated.View style={[styles.grow, slide(why, 16, 0)]}>
          <T v="strong">
            4.6 · {VERDICTS.A.word} {VERDICTS.A.emoji}
          </T>
          <View style={styles.reasons}>
            <Chip tint={c.gradeASoft} style={styles.reason}>
              <T v="caption" style={{ color: c.gradeA }}>
                High protein
              </T>
            </Chip>
            <Chip tint={c.gradeASoft} style={styles.reason}>
              <T v="caption" style={{ color: c.gradeA }}>
                Good fibre
              </T>
            </Chip>
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

function Macro({ label, value, unit, color, delay }: { label: string; value: number; unit: string; color: string; delay: number }) {
  const { c } = useTheme();
  const v = useAppear(delay, false);
  const n = useCountUp(value, 1000, delay);
  return (
    <Animated.View style={[styles.macro, { backgroundColor: c.surfaceAlt }, slide(v, 0, 10)]}>
      <T v="caption" color="textMuted">
        {label}
      </T>
      <T v="h2" num style={{ color }}>
        {Math.round(n)}
        <T v="caption" color="textMuted">
          {' '}
          {unit}
        </T>
      </T>
      <View style={[styles.macroTrack, { backgroundColor: c.track }]}>
        <View style={{ width: `${(n / 60) * 100}%`, height: '100%', borderRadius: 2, backgroundColor: color }} />
      </View>
    </Animated.View>
  );
}

// ── Act 3: say the meal, it is logged ──

const SAID = '2 rotis, a bowl of dal and some curd';
const HEARD = [
  { emoji: '🫓', name: 'Roti', qty: '× 2', kcal: 240 },
  { emoji: '🍲', name: 'Dal', qty: '1 bowl', kcal: 180 },
  { emoji: '🥣', name: 'Curd', qty: '½ cup', kcal: 98 },
];
const TYPE_START = 500;
const TYPE_MS = 42;

function Speak() {
  const { c } = useTheme();
  const bubble = useAppear(250, false);
  const [typed, setTyped] = useState(0);
  const heard = useAfter(TYPE_START + SAID.length * TYPE_MS + 250);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const wait = setTimeout(() => {
      timer = setInterval(() => setTyped(n => (n >= SAID.length ? n : n + 1)), TYPE_MS);
    }, TYPE_START);
    return () => {
      clearTimeout(wait);
      if (timer) clearInterval(timer);
    };
  }, []);

  return (
    <View style={[styles.fill, styles.padded]}>
      <View style={[styles.row, styles.speakTop]}>
        <Mic listening={!heard} />
        <Animated.View style={[styles.bubble, { backgroundColor: c.surfaceAlt }, slide(bubble, -12, 0)]}>
          <T v="strong" numberOfLines={2}>
            “{SAID.slice(0, typed)}
            {typed < SAID.length ? <T v="strong" color="brand">|</T> : '”'}
          </T>
        </Animated.View>
      </View>

      <View style={styles.heard}>
        {heard &&
          HEARD.map((item, i) => (
            <HeardRow key={item.name} {...item} delay={i * 180} />
          ))}
      </View>
    </View>
  );
}

function Mic({ listening }: { listening: boolean }) {
  const { c } = useTheme();
  const [ring] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!listening) return;
    const run = Animated.loop(Animated.timing(ring, { toValue: 1, duration: 1300, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    run.start();
    return () => {
      run.stop();
      ring.setValue(0);
    };
  }, [listening, ring]);
  const ripple = (shift: number) => {
    const t = Animated.modulo(Animated.add(ring, shift), 1);
    return {
      opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }),
      transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 2] }) }],
    };
  };
  return (
    <View style={styles.mic}>
      {listening && <Animated.View style={[styles.ripple, { backgroundColor: c.brand }, ripple(0)]} />}
      {listening && <Animated.View style={[styles.ripple, { backgroundColor: c.brand }, ripple(0.5)]} />}
      <View style={[styles.micButton, { backgroundColor: listening ? c.brand : c.brandSoft }]}>
        <Ionicons name={listening ? 'mic' : 'checkmark'} size={26} color={listening ? c.onBrand : c.brand} />
      </View>
    </View>
  );
}

function HeardRow({ emoji, name, qty, kcal, delay }: { emoji: string; name: string; qty: string; kcal: number; delay: number }) {
  const { c } = useTheme();
  const v = useAppear(delay);
  return (
    <Animated.View style={[styles.heardRow, { backgroundColor: c.surface, borderColor: c.border, shadowColor: c.text }, slide(v, 0, 16)]}>
      <T style={styles.heardEmoji}>{emoji}</T>
      <View style={styles.grow}>
        <T v="label">{name}</T>
        <T v="caption" color="textFaint">
          {qty}
        </T>
      </View>
      <T v="label" num style={{ color: c.calories }}>
        {kcal} kcal
      </T>
    </Animated.View>
  );
}

// ── Act 4: the whole day, and a word from the dietitian ──

const GOAL = 2000;
const EATEN = 1460;

function Day() {
  const { c } = useTheme();
  const [progress, setProgress] = useState(0);
  const eaten = useCountUp(EATEN, 900, 200);
  const streak = useAppear(900);
  const note = useAppear(2100);

  useEffect(() => {
    const timer = setTimeout(() => setProgress(EATEN / GOAL), 200);
    return () => clearTimeout(timer);
  }, []);

  const stats = [
    { label: 'Protein', value: '92 / 110 g', share: 0.84, color: c.protein, delay: 350 },
    { label: 'Water', value: '6 / 8 glasses', share: 0.75, color: c.carbs, delay: 500 },
    { label: 'Run', value: '3.2 km · 210 kcal', share: 0.64, color: c.route, delay: 650 },
  ];

  return (
    <View style={[styles.fill, styles.padded]}>
      <Animated.View style={[styles.streak, pop(streak, 0.4)]}>
        <Chip tint={c.dangerSoft}>
          <T v="caption" style={{ color: c.danger }}>
            🔥 12-day streak
          </T>
        </Chip>
      </Animated.View>

      <View style={[styles.row, styles.dayTop]}>
        <Ring progress={progress} size={128} stroke={11} color={c.calories} liquid>
          <T v="title" num style={styles.ringNumber}>
            {Math.round(eaten).toLocaleString('en-IN')}
          </T>
          <T v="caption" color="textMuted">
            of {GOAL.toLocaleString('en-IN')} kcal
          </T>
        </Ring>
        <View style={[styles.grow, styles.stats]}>
          {stats.map(s => (
            <Stat key={s.label} {...s} />
          ))}
        </View>
      </View>

      <Animated.View style={[styles.note, { backgroundColor: c.brandSoft }, slide(note, 0, 24)]}>
        <View style={[styles.avatar, { backgroundColor: c.surface }]}>
          <T style={styles.avatarFace}>👩‍⚕️</T>
        </View>
        <View style={styles.grow}>
          <T v="caption" color="brand">
            Your dietitian
          </T>
          <T v="small" numberOfLines={2}>
            Great protein today! Add a fruit around 5 pm 🍎
          </T>
        </View>
      </Animated.View>
    </View>
  );
}

function Stat({ label, value, share, color, delay }: { label: string; value: string; share: number; color: string; delay: number }) {
  const { c } = useTheme();
  const v = useAppear(delay, false);
  const fill = useCountUp(share, 900, delay);
  return (
    <Animated.View style={slide(v, 14, 0)}>
      <View style={styles.statHead}>
        <T v="caption" color="textMuted">
          {label}
        </T>
        <T v="caption" num>
          {value}
        </T>
      </View>
      <View style={[styles.statTrack, { backgroundColor: c.track }]}>
        <View style={{ width: `${fill * 100}%`, height: '100%', borderRadius: 3, backgroundColor: color }} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { minHeight: 0, gap: 10 },
  // Fills the room it is given, or keeps its set height and gives way only when room runs short.
  fillRoom: { flex: 1 },
  fixedRoom: { flexShrink: 1 },
  stage: {
    minHeight: 0,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  canvas: { height: CANVAS.h },
  glow: { position: 'absolute', top: -GLOW_BLEED, left: -GLOW_BLEED, right: -GLOW_BLEED, bottom: -GLOW_BLEED },
  caption: { paddingHorizontal: 8 },
  bars: { flexDirection: 'row', gap: 6, paddingHorizontal: 48 },
  bar: { flex: 1, height: 4, borderRadius: 2, overflow: 'hidden' },

  fill: { flex: 1 },
  padded: { paddingHorizontal: 14, paddingVertical: 16, gap: 14, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1, minWidth: 0 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },

  // Act 1
  snap: { width: SNAP.w, height: SNAP.h, alignSelf: 'center' },
  plateBox: { position: 'absolute', left: PLATE_LEFT, top: PLATE_TOP, width: PLATE, height: PLATE },
  plate: {
    ...StyleSheet.absoluteFill,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  well: { width: '80%', height: '80%', borderRadius: 999 },
  food: { position: 'absolute', width: FOOD_SIZE, height: FOOD_SIZE, alignItems: 'center', justifyContent: 'center' },
  foodEmoji: { fontSize: 29, lineHeight: 35 },
  plateClip: { ...StyleSheet.absoluteFill, borderRadius: 999, overflow: 'hidden', pointerEvents: 'none' },
  scan: { position: 'absolute', left: 0, right: 0, height: 24 },
  scanGlow: { ...StyleSheet.absoluteFill, opacity: 0.16 },
  scanLine: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2.5 },
  flash: { ...StyleSheet.absoluteFill, backgroundColor: '#FFFFFF' },
  noTouch: { pointerEvents: 'none' },
  tagAnchor: { position: 'absolute', width: 160, alignItems: 'center' },
  finder: { position: 'absolute', pointerEvents: 'none' },
  corner: { position: 'absolute', width: 30, height: 30 },
  status: { position: 'absolute', left: 0, right: 0, bottom: 6, alignItems: 'center' },

  // Act 2
  thumb: { width: 56, height: 56, borderRadius: 28, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  thumbFood: { fontSize: 26, lineHeight: 30 },
  thumbSide: { position: 'absolute', right: 2, bottom: 2, fontSize: 18, lineHeight: 22 },
  kcalRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: -4 },
  kcalUnit: { marginBottom: 4 },
  macros: { flexDirection: 'row', gap: 8, marginTop: -6 },
  macro: { flex: 1, borderRadius: radius.sm, padding: 8, gap: 2 },
  macroTrack: { height: 4, borderRadius: 2, marginTop: 4, overflow: 'hidden' },
  grade: {
    width: 58,
    height: 58,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  reasons: { flexDirection: 'row', gap: 6, marginTop: 6 },
  reason: { paddingHorizontal: 8, paddingVertical: 3, borderWidth: 0, elevation: 0, shadowOpacity: 0 },

  // Act 3
  speakTop: { alignItems: 'flex-start', marginTop: 6 },
  mic: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center' },
  ripple: { position: 'absolute', width: 54, height: 54, borderRadius: 27 },
  micButton: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  bubble: { flex: 1, minHeight: 64, borderRadius: 18, borderTopLeftRadius: 4, paddingHorizontal: 14, paddingVertical: 10, justifyContent: 'center' },
  heard: { gap: 8, minHeight: 156 },
  heardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  heardEmoji: { fontSize: 24, lineHeight: 30 },

  // Act 4
  streak: { position: 'absolute', top: 12, right: 12, zIndex: 1 },
  dayTop: { gap: 16 },
  ringNumber: { lineHeight: 30 },
  stats: { gap: 12 },
  statHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  statTrack: { height: 6, borderRadius: 3, overflow: 'hidden' },
  note: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: radius.md, borderBottomLeftRadius: 4 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarFace: { fontSize: 22, lineHeight: 28 },
});
