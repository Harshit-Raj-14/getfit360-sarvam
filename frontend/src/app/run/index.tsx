import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Linking, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, tap } from '@/components/Button';
import { LiveMap, liveMapBuilt } from '@/components/LiveMap';
import { RouteLine } from '@/components/RouteLine';
import { RunCountdown } from '@/components/RunCountdown';
import { T } from '@/components/T';
import { useLatestWeightKg, useMapStatus } from '@/hooks/queries';
import { confirm } from '@/lib/confirm';
import { goBack } from '@/lib/nav';
import { Segmented } from '@/components/ui';
import {
  elevationGain,
  formatClock,
  formatKm,
  highestPointM,
  KIND_LIST,
  KINDS,
  MAX_ACCURACY_M,
  MIN_RUN_M,
  paceOf,
  readKind,
  type RunKind,
  type RunPoint,
  topSpeedKmh,
} from '@/lib/run';
import { fmt } from '@/lib/units';
import {
  askForLocation,
  closeTracker,
  discardRun,
  finishRun,
  type LocationAccess,
  movingSeconds,
  openTracker,
  pauseRun,
  resumeRun,
  startRun,
  useTracking,
} from '@/lib/runTracker';
import { toast } from '@/lib/toast';
import { radius, useTheme } from '@/theme';

const AWAKE_TAG = 'run';

const ACCESS_MESSAGE: Record<Exclude<LocationAccess, 'granted'>, string> = {
  denied: 'No location permission. Tap to allow',
  blocked: 'Location is blocked. Tap to open Settings',
  off: 'Location is switched off on this phone',
};

/** What is under the route. "quiet" is the street map with no names on it: only the live map has it. */
type Ground = 'streets' | 'quiet' | 'satellite' | 'off';
const GROUND_KEY = 'af.run.ground';
const GROUNDS: { value: Ground; label: string; hint: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }[] = [
  { value: 'streets', label: 'Street map', hint: 'Streets, parks and areas, with their names', icon: 'map-legend' },
  { value: 'quiet', label: 'Street map, no names', hint: 'The same streets, nothing written on them', icon: 'map-outline' },
  { value: 'satellite', label: 'Satellite', hint: 'The real ground, from above', icon: 'satellite-variant' },
  { value: 'off', label: 'No map', hint: 'Only your route, on a plain page', icon: 'vector-polyline' },
];
/** Saved by versions from before the names could be hidden, which called the street map "outdoors". */
const readGround = (saved: string | null): Ground | null =>
  saved === 'outdoors' ? 'streets' : GROUNDS.some(g => g.value === saved) ? (saved as Ground) : null;
/** Room the buttons along the top take over the map. */
const TOP_BAR = 60;

const KIND_CHOICES: { value: RunKind; label: string }[] = KIND_LIST.map(k => ({ value: k, label: KINDS[k].label }));

/** Tracks a run, a walk or a bike ride with the phone's location: the route as it grows, the time, distance and pace. */
export default function RunTracker() {
  const { c } = useTheme();
  const t = useTracking();
  const weightKg = useLatestWeightKg();
  // `go`: opened from a "Start a run / walk / ride" button elsewhere, so it starts by itself once location is allowed.
  const params = useLocalSearchParams<{ kind?: string; go?: string }>();
  /** What Start will track. Once started, the tracker itself knows. */
  const [picked, setPicked] = useState<RunKind>(readKind(params.kind));
  /** Null until the user has answered the question. */
  const [access, setAccess] = useState<LocationAccess | null>(null);
  const [counting, setCounting] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [, setTick] = useState(0);
  const insets = useSafeAreaInsets();
  const active = t.status !== 'idle';
  const kind = active ? t.kind : picked;
  /** "run", "walk" or "ride", for the sentences. */
  const noun = KINDS[kind].noun;
  /** Enough ground covered for it to be saved. */
  const savable = t.distanceM >= MIN_RUN_M;
  // Which map, as the server switches them (system properties): Google's live map, which can be
  // moved and zoomed, when this build has its key; otherwise Mapbox's still picture of the
  // area; with neither, the route on a plain page.
  const mapStatus = useMapStatus().data;
  const live = liveMapBuilt && mapStatus?.google !== false;
  const mapbox = !live && mapStatus?.available === true;
  const grounds = live ? GROUNDS : mapbox ? GROUNDS.filter(g => g.value !== 'quiet') : [];
  // What is under the route. Remembered on this phone.
  const [chosen, setChosen] = useState<Ground>('streets');
  const ground: Ground = grounds.some(g => g.value === chosen) ? chosen : 'streets';
  const [choosing, setChoosing] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(GROUND_KEY)
      .then(saved => {
        const read = readGround(saved);
        if (read) setChosen(read);
      })
      .catch(() => {});
  }, []);
  function chooseGround(next: Ground) {
    setChoosing(false);
    setChosen(next);
    AsyncStorage.setItem(GROUND_KEY, next).catch(() => {});
  }
  const liveOn = live && ground !== 'off';
  const mapOn = mapbox && ground !== 'off';
  const climbed = useMemo(() => elevationGain(t.points), [t.points]);
  // Runs and rides also show how fast they got and how high.
  const peaks = KINDS[kind].peaks;
  const topSpeed = useMemo(() => (peaks ? topSpeedKmh(t.points) : null), [t.points, peaks]);
  const highest = useMemo(() => (peaks ? highestPointM(t.points) : null), [t.points, peaks]);
  // Before the first step the map still shows where the user is standing.
  const shown = useMemo<RunPoint[]>(
    () => (t.points.length > 0 ? t.points : (mapOn || liveOn) && t.here ? [{ ...t.here, t: 0, seg: 0 }] : []),
    [t.points, t.here, mapOn, liveOn],
  );

  // The screen stays on while this screen is open, so the numbers can be read mid-run.
  useEffect(() => {
    const on = activateKeepAwakeAsync(AWAKE_TAG).catch(() => {});
    return () => {
      // Only once it is on: switching off something still starting is an error in a browser.
      on.then(() => deactivateKeepAwake(AWAKE_TAG)).catch(() => {});
    };
  }, []);

  const startOnOpen = useRef(params.go === '1');
  const busyTracking = useRef(active);
  useEffect(() => {
    busyTracking.current = active;
  });

  const gotAccess = useCallback((result: LocationAccess) => {
    setAccess(result);
    if (result === 'granted') openTracker().catch(() => setAccess('off'));
    // Once only, and never over one already under way.
    if (result === 'granted' && startOnOpen.current && !busyTracking.current) setCounting(true);
    startOnOpen.current = false;
    return result;
  }, []);
  const getAccess = useCallback(() => askForLocation().then(gotAccess), [gotAccess]);

  useEffect(() => {
    askForLocation().then(gotAccess);
    return closeTracker;
  }, [gotAccess]);

  // The clock.
  useEffect(() => {
    if (t.status !== 'running') return;
    const timer = setInterval(() => setTick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, [t.status]);

  const leave = useCallback(async () => {
    if (!active) return goBack();
    if (!(await confirm(`Stop this ${noun}?`, `The ${noun} so far will not be saved.`, `Discard ${noun}`))) return;
    await discardRun();
    goBack();
  }, [active, noun]);

  // Android's back button must not drop a run without asking.
  useEffect(() => {
    if (!active && !counting) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (counting) setCounting(false);
      else leave();
      return true;
    });
    return () => sub.remove();
  }, [active, counting, leave]);

  async function start() {
    const result = access === 'granted' ? access : await getAccess();
    if (result === 'granted') setCounting(true);
    else if (result === 'blocked') Linking.openSettings().catch(() => {});
  }

  async function finish() {
    setFinishing(true);
    const run = await finishRun(weightKg);
    setFinishing(false);
    if (!run) return toast(`That was too short to save as a ${noun}`);
    router.replace({ pathname: '/run/[id]', params: { id: run.id, fresh: '1' } });
  }

  const seconds = movingSeconds(t);
  const status =
    t.status === 'running'
      ? KINDS[kind].doing
      : t.status === 'paused'
        ? 'Paused'
        : access === null || (access === 'granted' && t.accuracyM === null)
          ? 'Finding your location…'
          : 'Ready to start';

  // Said before the user finds out the hard way: what gets saved, and what is in the way of it.
  const weakGps = access === 'granted' && t.accuracyM !== null && t.accuracyM > MAX_ACCURACY_M;
  const note = weakGps
    ? 'GPS signal is weak here, so distance is not being counted. It works best outdoors, under open sky.'
    : !active
      ? `Go at least ${MIN_RUN_M} m for your ${noun} to be saved. It works best outdoors. If you forget to stop it, it ends by itself after 30 minutes without moving.`
      : !savable
        ? `${Math.max(1, Math.ceil(MIN_RUN_M - t.distanceM))} m more and this ${noun} can be saved.`
        : null;
  const pace = paceOf(kind, t.distanceM, seconds);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.surface }} edges={['top', 'left', 'right']}>
      <Stack.Screen options={{ gestureEnabled: !active, contentStyle: { backgroundColor: c.surface } }} />

      <View style={styles.page}>
        {liveOn && shown.length > 0 ? (
          <LiveMap
            points={t.points}
            here={t.here}
            look={ground === 'satellite' ? 'satellite' : ground === 'quiet' ? 'quiet' : 'streets'}
            color={c.route}
            topInset={TOP_BAR}
            style={StyleSheet.absoluteFill}
          />
        ) : shown.length > 0 ? (
          <RouteLine
            points={shown}
            color={c.route}
            background={c.surface}
            strokeWidth={6}
            map={mapOn}
            mapStyle={ground === 'satellite' ? 'satellite' : 'outdoors'}
            // The far end of the line is the user: an arrow that points the way they are heading.
            arrow={t.heading}
            style={mapOn ? StyleSheet.absoluteFill : styles.route}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.empty]}>
            <Here color={c.route} found={t.here !== null} />
            <T v="small" color="textMuted" center>
              {active ? 'Start moving and your route draws here' : 'Your route will draw here'}
            </T>
          </View>
        )}

        <View style={styles.top} pointerEvents="box-none">
          <RoundButton icon="chevron-back" label="Back" onPress={leave} />
          <View style={{ flexDirection: 'row', gap: 10 }} pointerEvents="box-none">
            <Gps accuracyM={access === 'granted' ? t.accuracyM : null} />
            {grounds.length > 0 && <RoundButton icon="layers" label="Choose the map under your route" onPress={() => setChoosing(open => !open)} />}
            {!active && <RoundButton icon="time-outline" label="Your runs, walks and rides" onPress={() => router.push('/run/history')} />}
          </View>
        </View>

        {choosing && <GroundMenu grounds={grounds} value={ground} onChoose={chooseGround} onClose={() => setChoosing(false)} />}
      </View>

      <View style={[styles.panel, { backgroundColor: c.bg, paddingBottom: insets.bottom + 12 }]}>
        {access !== null && access !== 'granted' ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => (access === 'blocked' ? Linking.openSettings().catch(() => {}) : getAccess())}
            style={[styles.banner, { backgroundColor: c.dangerSoft }]}
          >
            <Ionicons name="locate" size={18} color={c.danger} />
            <T v="strong" color="danger" style={{ flex: 1 }}>
              {ACCESS_MESSAGE[access]}
            </T>
          </Pressable>
        ) : (
          <T v="strong" style={styles.status}>
            {status}
          </T>
        )}

        {!active && <Segmented options={KIND_CHOICES} value={picked} onChange={setPicked} />}

        <View style={styles.stats}>
          <Stat value={formatClock(seconds)} label="Time" />
          <Stat value={formatKm(t.distanceM)} label="Distance (km)" big />
          <Stat value={pace.value ?? '--'} label={`Avg ${pace.label.toLowerCase()} (${pace.unit})`} />
        </View>
        {active && (t.steps !== null || climbed !== null || topSpeed !== null || highest !== null) && (
          <View style={styles.stats}>
            {t.steps !== null && <Stat value={fmt(t.steps)} label="Steps" small />}
            {climbed !== null && <Stat value={`${fmt(climbed)} m`} label="Climbed" small />}
            {topSpeed !== null && <Stat value={`${topSpeed.toFixed(1)}`} label="Max km/h" small />}
            {highest !== null && <Stat value={`${fmt(highest)} m`} label="Highest" small />}
          </View>
        )}

        {note && (
          <View style={[styles.note, { backgroundColor: weakGps ? c.dangerSoft : c.surfaceAlt }]}>
            <Ionicons name={weakGps ? 'warning-outline' : 'information-circle-outline'} size={17} color={weakGps ? c.danger : c.textMuted} />
            <T v="small" color={weakGps ? 'danger' : 'textMuted'} style={{ flex: 1 }}>
              {note}
            </T>
          </View>
        )}

        {t.status === 'idle' ? (
          <Button title={`Start ${noun}`} icon="play" onPress={start} disabled={access === null} />
        ) : t.status === 'running' ? (
          <Button title="Pause" icon="pause" variant="secondary" onPress={pauseRun} />
        ) : (
          <View style={styles.actions}>
            <Button title="Resume" icon="play" variant="secondary" onPress={resumeRun} style={{ flex: 1 }} />
            {savable ? (
              <Button title="Finish" icon="flag" onPress={finish} loading={finishing} style={{ flex: 1 }} />
            ) : (
              // Too short to save: saying so here beats a surprise after tapping Finish.
              <Button title="Discard" icon="trash-outline" variant="danger" onPress={leave} style={{ flex: 1 }} />
            )}
          </View>
        )}
      </View>

      {counting && (
        <RunCountdown
          kind={picked}
          onDone={() => {
            setCounting(false);
            startRun(picked, weightKg);
          }}
        />
      )}
    </SafeAreaView>
  );
}

function Stat({ value, label, big, small }: { value: string; label: string; big?: boolean; small?: boolean }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
      <T v={big ? 'display' : small ? 'strong' : 'h2'} num>
        {value}
      </T>
      <T v="caption" color="textMuted">
        {label}
      </T>
    </View>
  );
}

function RoundButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      onPress={() => {
        tap();
        onPress();
      }}
      style={[styles.round, { backgroundColor: c.surfaceAlt }]}
    >
      <Ionicons name={icon} size={20} color={c.text} />
    </Pressable>
  );
}

/** The maps that can go under the route, opened from the layers button: each with its name and what it shows. */
function GroundMenu({ grounds, value, onChoose, onClose }: { grounds: typeof GROUNDS; value: Ground; onChoose: (g: Ground) => void; onClose: () => void }) {
  const { c } = useTheme();
  return (
    <>
      {/* A tap anywhere else closes it. */}
      <Pressable accessibilityLabel="Close the map choices" style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={[styles.menu, { backgroundColor: c.surface }]} accessibilityRole="menu">
        <T v="label" color="textMuted" style={styles.menuTitle}>
          Map type
        </T>
        {grounds.map(g => {
          const on = g.value === value;
          return (
            <Pressable
              key={g.value}
              accessibilityRole="menuitem"
              accessibilityState={{ selected: on }}
              onPress={() => {
                tap();
                onChoose(g.value);
              }}
              style={({ pressed }) => [styles.menuItem, { backgroundColor: on ? c.brandSoft : pressed ? c.surfaceAlt : 'transparent' }]}
            >
              <View style={[styles.menuIcon, { backgroundColor: on ? c.brand : c.surfaceAlt }]}>
                <MaterialCommunityIcons name={g.icon} size={20} color={on ? c.surface : c.text} />
              </View>
              <View style={{ flex: 1 }}>
                <T v="strong">{g.label}</T>
                <T v="caption" color="textMuted">
                  {g.hint}
                </T>
              </View>
              {on && <Ionicons name="checkmark" size={18} color={c.brand} />}
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

/** Three bars: how well the phone knows where it is. */
function Gps({ accuracyM }: { accuracyM: number | null }) {
  const { c } = useTheme();
  const bars = accuracyM === null ? 0 : accuracyM <= 12 ? 3 : accuracyM <= MAX_ACCURACY_M ? 2 : 1;
  const color = bars >= 2 ? c.brand : c.danger;
  return (
    // The bars only show the signal; a tap says in words what they mean.
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`GPS signal ${['searching', 'weak', 'fair', 'good'][bars]}`}
      hitSlop={8}
      onPress={() => {
        tap();
        toast(
          accuracyM === null
            ? 'Still finding your location. Step outside, under open sky.'
            : bars === 1
              ? `GPS is weak (within ${Math.round(accuracyM)} m). Distance is not counted until it improves.`
              : `GPS is ${bars === 3 ? 'good' : 'fair'}: your position is known to within ${Math.round(accuracyM)} m.`,
        );
      }}
      style={({ pressed }) => [styles.gps, { backgroundColor: c.surfaceAlt, opacity: pressed ? 0.6 : 1 }]}
    >
      <View style={styles.bars}>
        {[1, 2, 3].map(n => (
          <View key={n} style={{ width: 4, height: 4 + n * 4, borderRadius: 1, backgroundColor: n <= bars ? color : c.textFaint }} />
        ))}
      </View>
      <T v="caption" color="textMuted">
        GPS
      </T>
    </Pressable>
  );
}

/** A dot where the run will begin; it pulses while the phone is still finding itself. */
function Here({ color, found }: { color: string; found: boolean }) {
  const pulse = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1600, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <View style={styles.here}>
      <Animated.View
        style={[
          styles.halo,
          {
            backgroundColor: color,
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }],
          },
        ]}
      />
      <View style={[styles.dot, { backgroundColor: color, opacity: found ? 1 : 0.5 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  // Clear of the buttons along the top.
  route: { position: 'absolute', top: 64, left: 12, right: 12, bottom: 12 },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 10 },
  round: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', elevation: 2 },
  gps: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 12, borderRadius: 19 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  menu: {
    position: 'absolute',
    top: TOP_BAR,
    right: 16,
    width: 280,
    maxWidth: '92%',
    padding: 8,
    borderRadius: radius.lg,
    gap: 2,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  menuTitle: { paddingHorizontal: 8, paddingTop: 4, paddingBottom: 6 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8, borderRadius: radius.sm },
  menuIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  here: { width: 96, height: 96, alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: 96, height: 96, borderRadius: 48 },
  dot: { width: 18, height: 18, borderRadius: 9 },
  panel: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: 20,
    paddingTop: 18,
    gap: 16,
  },
  status: { textAlign: 'center' },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: radius.sm },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: radius.sm },
  stats: { flexDirection: 'row', alignItems: 'flex-end' },
  actions: { flexDirection: 'row', gap: 12 },
});
