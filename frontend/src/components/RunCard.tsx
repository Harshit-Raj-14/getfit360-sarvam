import { MaterialCommunityIcons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Pattern, Rect, Stop } from 'react-native-svg';
import { longDate } from '@/lib/dates';
import { formatDuration, formatKm, kindName, KINDS, kindOf, paceOf, type Run } from '@/lib/run';
import { fmt } from '@/lib/units';
import { fontFor, radius } from '@/theme';
import type { MapStyle } from '@/lib/runMap';
import { RouteLine } from './RouteLine';

// The picture of a run that gets shared. It looks the same whatever theme the app is in,
// so each look carries its own colours instead of following the app's.

export type RunLook = 'light' | 'night' | 'green' | 'map';
/** "post" is 4:5, the tallest picture Instagram shows whole in the feed; "story" is 9:16, a full screen. */
export type RunShape = 'post' | 'story';

interface Look {
  /** The page, top to bottom. */
  page: [string, string];
  ink: string;
  muted: string;
  /** Labels and the logo. */
  accent: string;
  /** The line, from the start of the run to the finish. */
  line: [string, string];
  /** The dots behind the route, like the squares of a map. */
  grid: string;
  divider: string;
  /** The route is drawn on a street map, in a panel of its own. */
  map?: boolean;
}

const LOOKS: Record<RunLook, Look> = {
  light: {
    page: ['#FFFFFF', '#DCEBFB'],
    ink: '#101A2B',
    muted: '#64708A',
    accent: '#1485F5',
    line: ['#0A6CF0', '#3CC4FF'],
    grid: '#C3D6EC',
    divider: '#C9DBF0',
  },
  night: {
    page: ['#0A1020', '#13294A'],
    ink: '#FFFFFF',
    muted: '#93A6C4',
    accent: '#6DB8FF',
    line: ['#3D9BFF', '#7DF5D2'],
    grid: '#24385A',
    divider: '#263B5E',
  },
  green: {
    page: ['#22845B', '#0E4630'],
    ink: '#FFFFFF',
    muted: '#B4DCC8',
    accent: '#D3F5E3',
    line: ['#FFFFFF', '#C8F7DC'],
    grid: '#3A9570',
    divider: '#3D946F',
  },
  // The page of "light" around a map. The line is one strong blue with a white edge, to stand out from the streets.
  map: {
    page: ['#FFFFFF', '#E7F0FA'],
    ink: '#101A2B',
    muted: '#64708A',
    accent: '#1485F5',
    line: ['#0A5CF5', '#0A84FF'],
    grid: '#D3E0EF',
    divider: '#C9DBF0',
    map: true,
  },
};

export const RUN_LOOKS: { value: RunLook; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'night', label: 'Night' },
  { value: 'green', label: 'Green' },
];
/** Offered only when the server has a map key: see useMapStatus. */
export const RUN_MAP_LOOK: { value: RunLook; label: string } = { value: 'map', label: 'Map' };
export const RUN_SHAPES: { value: RunShape; label: string }[] = [
  { value: 'post', label: 'Post' },
  { value: 'story', label: 'Story' },
];
export const RUN_SHAPE_RATIO: Record<RunShape, number> = { post: 4 / 5, story: 9 / 16 };

interface Props {
  run: Run;
  look?: RunLook;
  shape?: RunShape;
  animate?: boolean;
  onDrawn?: () => void;
  /** For the map look: whether the map loaded. */
  onMap?: (loaded: boolean) => void;
  /** For the map look: drawn streets, or the real ground from above. */
  mapStyle?: MapStyle;
  /** Square corners: for the picture posted to the community feed, where posts run from edge to edge. */
  square?: boolean;
}

export const RunCard = React.forwardRef<View, Props>(function RunCard({ run, look = 'light', shape = 'post', animate, onDrawn, onMap, mapStyle, square }, ref) {
  const k = LOOKS[look];
  const kind = kindOf(run);
  const pace = paceOf(kind, run.distanceM, run.durationS);
  const story = shape === 'story';
  // The page behind everything is drawn to the card's measured size. Sized as "100%" it
  // stopped short of the right and bottom edges on Android, leaving a paler strip there.
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const hasSteps = KINDS[kind].steps && run.steps != null && run.steps > 0;
  const hasClimb = run.elevationGainM != null;
  // Top speed and the highest point, for runs and rides: a line of their own under the numbers, which are full.
  const peaks = KINDS[kind].peaks
    ? [
        run.maxSpeedKmh != null ? { label: 'MAX SPEED', value: `${run.maxSpeedKmh.toFixed(1)} km/h` } : null,
        run.maxElevationM != null ? { label: 'HIGHEST', value: `${fmt(run.maxElevationM)} m` } : null,
      ].filter(p => p !== null)
    : [];
  return (
    // collapsable={false} keeps this a real view on Android, so it can be captured.
    <View
      ref={ref}
      collapsable={false}
      onLayout={e => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={[styles.card, { aspectRatio: RUN_SHAPE_RATIO[shape], backgroundColor: k.page[0] }, story && styles.story, square && styles.square]}
    >
      {size && (
      <Svg style={styles.page} width={size.w} height={size.h}>
        <Defs>
          <LinearGradient id="page" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={k.page[0]} />
            <Stop offset="1" stopColor={k.page[1]} />
          </LinearGradient>
          <Pattern id="grid" width="22" height="22" patternUnits="userSpaceOnUse">
            <Circle cx="11" cy="11" r="1.1" fill={k.grid} />
          </Pattern>
        </Defs>
        <Rect width={size.w} height={size.h} fill="url(#page)" />
        <Rect width={size.w} height={size.h} fill="url(#grid)" />
      </Svg>
      )}

      <View style={styles.top}>
        <View style={styles.brand}>
          {/* The app's own logo and name, large enough to be read on a shared picture. */}
          <Image source={require('../../assets/icon.png')} style={styles.logo} />
          <Text style={[styles.brandName, { color: k.ink }, fontFor(styles.brandName.fontWeight)]}>GetFit 360</Text>
        </View>
        <Text style={[styles.date, { color: k.muted }, fontFor(styles.date.fontWeight)]}>{longDate(run.logDate)}</Text>
      </View>

      <View style={styles.titleRow}>
        {/* Says at a glance whether this was a run, a walk or a ride. */}
        <View style={[styles.kind, { backgroundColor: k.accent }]}>
          <MaterialCommunityIcons name={KINDS[kind].icon} size={15} color={k.page[0]} />
        </View>
        <Text style={[styles.title, { color: k.muted }, fontFor(styles.title.fontWeight)]} numberOfLines={1}>
          {run.title.trim() || kindName(kind)}
        </Text>
      </View>
      <Text style={[styles.distance, { color: k.ink }, story && styles.distanceStory, fontFor(styles.distance.fontWeight)]} numberOfLines={1} adjustsFontSizeToFit>
        {formatKm(run.distanceM)}
        <Text style={[styles.unit, { color: k.accent }, fontFor(styles.unit.fontWeight)]}> km</Text>
      </Text>

      <RouteLine
        points={run.route}
        color={k.line[0]}
        colorEnd={k.line[1]}
        background={k.map ? '#FFFFFF' : k.page[look === 'light' ? 0 : 1]}
        strokeWidth={5}
        glow
        kmMarks
        map={k.map}
        mapStyle={mapStyle}
        onMap={onMap}
        animate={animate}
        onDrawn={onDrawn}
        style={[styles.route, k.map && [styles.map, { backgroundColor: k.grid }]]}
      />

      <View style={[styles.stats, { borderTopColor: k.divider }]}>
        <Stat label={pace.label} value={pace.value ?? '–'} unit={pace.value ? pace.unit : ''} k={k} />
        <View style={[styles.rule, { backgroundColor: k.divider }]} />
        <Stat label="Time" value={formatDuration(run.durationS)} k={k} />
        <View style={[styles.rule, { backgroundColor: k.divider }]} />
        <Stat label="Burned" value={fmt(run.caloriesKcal)} unit="kcal" k={k} />
        {/* Steps and the climb, when the phone measured them, sit on the same line as the rest. */}
        {hasSteps && <View style={[styles.rule, { backgroundColor: k.divider }]} />}
        {hasSteps && <Stat label="Steps" value={fmt(run.steps!)} k={k} />}
        {hasClimb && <View style={[styles.rule, { backgroundColor: k.divider }]} />}
        {hasClimb && <Stat label="Climbed" value={fmt(run.elevationGainM!)} unit="m" k={k} />}
      </View>
      {peaks.length > 0 && (
        <View style={styles.peaks}>
          {peaks.map(p => (
            <Text key={p.label} style={[styles.peak, { color: k.ink }, fontFor(styles.peak.fontWeight)]} numberOfLines={1}>
              <Text style={[styles.label, { color: k.accent }, fontFor(styles.label.fontWeight)]}>{p.label} </Text>
              {p.value}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
});

function Stat({ label, value, unit, k }: { label: string; value: string; unit?: string; k: Look }) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.label, { color: k.accent }, fontFor(styles.label.fontWeight)]}>{label.toUpperCase()}</Text>
      <Text style={[styles.value, { color: k.ink }, fontFor(styles.value.fontWeight)]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
        {!!unit && <Text style={[styles.valueUnit, { color: k.muted }, fontFor(styles.valueUnit.fontWeight)]}> {unit}</Text>}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { position: 'absolute', left: 0, top: 0 },
  card: { borderRadius: radius.lg, overflow: 'hidden', paddingTop: 20, paddingBottom: 18, paddingHorizontal: 22 },
  // Instagram lays its own buttons over the top and bottom of a story.
  story: { paddingTop: 64, paddingBottom: 72 },
  square: { borderRadius: 0 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  logo: { width: 22, height: 22, borderRadius: 6 },
  brandName: { fontSize: 15, lineHeight: 20, fontWeight: '800', letterSpacing: 0.2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  kind: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  date: { fontSize: 11, lineHeight: 15, fontWeight: '600' },
  title: { flex: 1, fontSize: 14, lineHeight: 19, fontWeight: '600' },
  distance: { fontSize: 60, lineHeight: 64, fontWeight: '800', letterSpacing: -2, fontVariant: ['tabular-nums'] },
  distanceStory: { fontSize: 72, lineHeight: 76 },
  unit: { fontSize: 22, fontWeight: '800', letterSpacing: 0 },
  route: { flex: 1, alignSelf: 'stretch', marginVertical: 8 },
  map: { borderRadius: 16, overflow: 'hidden', marginTop: 10, marginBottom: 14 },
  stats: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, paddingTop: 14 },
  rule: { width: 1, height: 28 },
  // Up to five across, so the space around each is kept small.
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 2 },
  label: { fontSize: 9.5, lineHeight: 13, fontWeight: '700', letterSpacing: 1.1 },
  value: { fontSize: 17, lineHeight: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  valueUnit: { fontSize: 10.5, fontWeight: '600' },
  peaks: { flexDirection: 'row', justifyContent: 'center', gap: 18, marginTop: 10 },
  peak: { fontSize: 13, lineHeight: 17, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
