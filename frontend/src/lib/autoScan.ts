import AsyncStorage from '@react-native-async-storage/async-storage';
import { copyAsync, deleteAsync, documentDirectory, getInfoAsync, makeDirectoryAsync, readDirectoryAsync } from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { ApiError } from '@/api/errors';
import type { MealItem, MealTimes, MealType } from '@/api/types';
import { analyzeMeal } from '@/hooks/queries';
import { foodLabeler, foodScore } from '../../modules/food-labeler';
import { addDays, fromYmd, today, toYmd } from './dates';
import { mealOfTheMoment } from './meals';
import { prepareMealPhoto } from './photo';

// Auto-scan: meals found in the photos the user takes with the phone's own camera.
//
// It runs while the app is open (when it opens or comes back to the front): phones do not let
// an app look through new photos in the background. Each run:
//   1. looks at the camera photos taken today and yesterday that it has not looked at before,
//      as the question that switches it on says it will (screenshots and saved pictures are not
//      camera photos and are passed over);
//   2. asks the phone itself whether each shows food (modules/food-labeler), so photos of
//      people, papers and places never leave the phone;
//   3. puts food photos taken within GROUP_GAP_MS of each other together as one meal, and sends
//      only the clearest of them to the AI, which has a daily allowance of its own for these.
//      Newest first, and each meal as soon as its photos are looked at, so a photo just taken
//      is read before anything older; Today shows it straight away, while it is being read;
//   4. keeps what the AI found, with the photo, for the user to add, change or skip.
// Every photo is looked at once. Nothing is logged without the user saying so.

/** Photos this close together are taken to be of one meal. */
const GROUP_GAP_MS = 15 * 60_000;
/** The most recent photos looked at in one run. */
const LOOK_AT_MOST = 60;
/** The longer side of the small copy the phone checks for food. */
const LABEL_SIDE = 512;

const KEY = 'af.autoScan.v1';
const FOLDER = `${documentDirectory ?? ''}auto-scan/`;

/** A meal found in the gallery, waiting for the user. */
export interface FoundMeal {
  id: string;
  /** When the photo was taken, in milliseconds. */
  takenAt: number;
  logDate: string;
  mealType: MealType;
  /** A copy of the photo kept by the app. */
  photoUri: string;
  analysisId: string;
  items: MealItem[];
  /** Shown to the user already, so it does not pop up again by itself. */
  seen: boolean;
}

interface AutoScanState {
  enabled: boolean;
  /** When it was switched on. */
  since: number;
  /** Photos looked at already: their id and when they were taken. */
  checked: Record<string, number>;
  found: FoundMeal[];
  /** The day's allowance ran out: the AI is not asked again before this. */
  pausedUntil: number;
  /** The log screen has offered auto-scan once already: it does not ask again by itself. */
  offered: boolean;
  /** How the last look through the gallery went: shown while the app is being built, to see why nothing was found. */
  lastRun: ScanReport | null;
}

/** One look through the gallery, in numbers. */
export interface ScanReport {
  at: number;
  /** Photos from today and yesterday not looked at before. */
  fresh: number;
  /** Of those, taken with the phone's camera. */
  camera: number;
  /** Of those, showing food by the phone's own check. */
  food: number;
  /** Meals the AI read from them. */
  meals: number;
  /** What went wrong, when something did. */
  error: string | null;
}

const OFF: AutoScanState = { enabled: false, since: 0, checked: {}, found: [], pausedUntil: 0, offered: false, lastRun: null };
/** How long to wait before asking again once the day's allowance has run out. */
const PAUSE_MS = 60 * 60_000;

/** Auto-scan needs the phone's own food check; it is not in a browser, nor in builds made before it. */
export const autoScanAvailable = Platform.OS !== 'web' && !!foodLabeler && !!documentDirectory;

let state: AutoScanState = OFF;
const listeners = new Set<() => void>();

function set(changes: Partial<AutoScanState>) {
  state = { ...state, ...changes };
  listeners.forEach(l => l());
  AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {});
}

const loaded: Promise<void> = autoScanAvailable
  ? AsyncStorage.getItem(KEY)
      .then(raw => {
        if (!raw) return;
        state = { ...OFF, ...JSON.parse(raw) };
        listeners.forEach(l => l());
      })
      .catch(() => {})
  : Promise.resolve();

export function useAutoScan(): AutoScanState {
  return useSyncExternalStore(
    cb => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => state,
  );
}

type MediaLibrary = typeof import('expo-media-library');

/** Loaded only when needed: a build made before auto-scan has no such module. */
function mediaLibrary(): MediaLibrary | null {
  if (!autoScanAvailable) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-media-library');
  } catch {
    return null;
  }
}

/**
 * Photos from before this are not looked at: the start of yesterday. A meal photographed before
 * auto-scan was switched on is found too: it is what the user is told when they switch it on,
 * and what they switch it on for.
 */
function lookFrom(): number {
  return fromYmd(addDays(today(), -1)).getTime();
}

/**
 * Switches auto-scan on: asks for the photos, then looks at them. `limited` when the user let
 * the app see only some photos (newer ones are then not seen); `denied` when they said no.
 */
export async function turnOnAutoScan(mealTimes: MealTimes): Promise<'on' | 'limited' | 'denied'> {
  const ml = mediaLibrary();
  if (!ml) return 'denied';
  await loaded;
  const access = await ml.requestPermissionsAsync(false, ['photo']);
  if (!access.granted) return 'denied';
  set({ enabled: true, since: state.enabled ? state.since : Date.now() });
  scanGallery(mealTimes);
  return access.accessPrivileges === 'limited' ? 'limited' : 'on';
}

export async function turnOffAutoScan(): Promise<void> {
  await loaded;
  const photos = state.found.map(f => f.photoUri);
  set({ ...OFF, offered: state.offered });
  await Promise.all(photos.map(uri => deleteAsync(uri, { idempotent: true }).catch(() => {})));
}

/** Forgets everything, e.g. when the user signs out. */
export async function clearAutoScan(): Promise<void> {
  if (!autoScanAvailable) return;
  await turnOffAutoScan();
  set({ offered: false });
  await deleteAsync(FOLDER, { idempotent: true }).catch(() => {});
}

/**
 * True the first time it is asked while auto-scan is off: the log screen then offers it, once.
 * Waits for what is kept on the phone, so it is not offered again after a restart.
 */
export async function shouldOfferAutoScan(): Promise<boolean> {
  if (!autoScanAvailable) return false;
  await loaded;
  if (state.enabled || state.offered) return false;
  set({ offered: true });
  return true;
}

/** The meals found have all been shown: they no longer pop up by themselves. */
export function markFoundSeen() {
  if (state.found.some(f => !f.seen)) set({ found: state.found.map(f => ({ ...f, seen: true })) });
}

/**
 * Takes a found meal off the list: added, skipped, or opened to be changed. Its photo is
 * kept when the meal is still being changed; it is cleared away a day later.
 */
export function dropFound(id: string, opts: { keepPhoto?: boolean } = {}) {
  const meal = state.found.find(f => f.id === id);
  if (!meal) return;
  set({ found: state.found.filter(f => f.id !== id) });
  if (!opts.keepPhoto) deleteAsync(meal.photoUri, { idempotent: true }).catch(() => {});
}

let running: Promise<void> | null = null;
/** Asked for again while a run was going: one more run follows it, so a photo just taken is not left until the next time the app opens. */
let again: MealTimes | null = null;

/**
 * Looks for new meals in the gallery, each put under the meal of the user's day (`mealTimes`)
 * nearest when its photo was taken. Safe to call often: one run at a time, and quick when
 * there is nothing new.
 */
export function scanGallery(mealTimes: MealTimes): Promise<void> {
  if (running) {
    again = mealTimes;
    return running;
  }
  running = scan(mealTimes)
    .catch(err => {
      // Only a nicety: the next run tries again.
      set({ lastRun: { at: Date.now(), fresh: 0, camera: 0, food: 0, meals: 0, ...state.lastRun, error: reason(err) } });
    })
    .finally(() => {
      running = null;
      reading(null);
      const next = again;
      again = null;
      if (next) scanGallery(next);
    });
  return running;
}

/** A food photo found on the phone whose meal the AI is reading now: shown at once, before the meal is known. */
export interface ReadingPhoto {
  uri: string;
  takenAt: number;
}

// Not kept with the rest: it only means something while this run of the app is reading it.
let nowReading: ReadingPhoto | null = null;
const readingListeners = new Set<() => void>();
function reading(photo: ReadingPhoto | null) {
  if (nowReading === photo) return;
  nowReading = photo;
  readingListeners.forEach(l => l());
}

/** The photo being read by the AI now, if one is. */
export function useReadingPhoto(): ReadingPhoto | null {
  return useSyncExternalStore(
    cb => {
      readingListeners.add(cb);
      return () => readingListeners.delete(cb);
    },
    () => nowReading,
    () => nowReading,
  );
}

/**
 * While the app is open, a photo added to the gallery is looked at straight away (a phone may
 * also let the app stay on screen beside the camera). Returns the way to stop listening.
 */
export function watchGallery(onChange: () => void): () => void {
  const ml = mediaLibrary();
  if (!ml?.addListener) return () => {};
  try {
    const sub = ml.addListener(event => {
      if (event.hasIncrementalChanges === false || event.insertedAssets?.length) onChange();
    });
    return () => sub.remove();
  } catch {
    return () => {};
  }
}

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 160);

interface Candidate {
  id: string;
  takenAt: number;
  uri: string;
  width: number;
  height: number;
  /** How sure the phone is that it shows food. */
  score: number;
}

async function scan(mealTimes: MealTimes) {
  await loaded;
  const ml = mediaLibrary();
  if (!state.enabled || !ml) return;
  if (!(await ml.getPermissionsAsync(false, ['photo'])).granted) return;
  if (state.pausedUntil > Date.now()) return;

  const from = lookFrom();
  try {
    await look(ml, from, mealTimes);
  } finally {
    // Clearing up comes after the looking, so a new photo is not kept waiting for it.
    await tidy(from);
  }
}

/**
 * The newest photos are looked at first, and each meal is sent to the AI as soon as its photos
 * are all looked at (the next older photo is too far apart in time to be part of it), before
 * any older photo. So the photo just taken is read first, not after every photo of two days.
 */
async function look(ml: MediaLibrary, from: number, mealTimes: MealTimes) {
  const recent = await new ml.Query()
    .eq(ml.AssetField.MEDIA_TYPE, ml.MediaType.IMAGE)
    .gt(ml.AssetField.CREATION_TIME, from)
    .orderBy({ key: ml.AssetField.CREATION_TIME, ascending: false })
    .limit(LOOK_AT_MOST)
    .exeForMetadata();
  const unseen = recent.filter(a => a.creationTime != null && !(a.id in state.checked));
  const report: ScanReport = { at: Date.now(), fresh: unseen.length, camera: 0, food: 0, meals: 0, error: null };
  if (!unseen.length) {
    set({ lastRun: report });
    return;
  }

  // Photos found not to be camera photos of food, noted together rather than one write each.
  let done: Record<string, number> = {};
  const note = () => {
    if (Object.keys(done).length) set({ checked: { ...state.checked, ...done } });
    done = {};
  };

  /** Reads one meal's photos. False when the run should stop: offline, the server failing, or out of today's allowance. */
  async function readMeal(group: Candidate[]): Promise<boolean> {
    note();
    const ids = Object.fromEntries(group.map(p => [p.id, p.takenAt]));
    // More photos of a meal found already.
    const known = state.found.some(f => group.some(p => Math.abs(p.takenAt - f.takenAt) <= GROUP_GAP_MS));
    if (!known) {
      const best = group.reduce((a, b) => (b.score > a.score ? b : a));
      reading({ uri: best.uri, takenAt: best.takenAt });
      try {
        const meal = await read(best, mealTimes);
        if (meal) {
          report.meals++;
          set({ found: [...state.found, meal].sort((a, b) => b.takenAt - a.takenAt), lastRun: { ...report } });
        }
      } catch (err) {
        set({ lastRun: { ...report, error: reason(err) } });
        // Out of today's allowance, or offline: these photos are looked at again next time.
        if (err instanceof ApiError && err.status === 429) set({ pausedUntil: Date.now() + PAUSE_MS });
        if (err instanceof ApiError && (err.status === 0 || err.status === 429 || err.status >= 500)) return false;
      } finally {
        reading(null);
      }
    }
    set({ checked: { ...state.checked, ...ids } });
    return true;
  }

  // Newest first. `meal` gathers the photos of one meal: each one taken within GROUP_GAP_MS of the one after it.
  let meal: Candidate[] = [];
  for (const asset of unseen) {
    const takenAt = asset.creationTime!;
    // This photo is too long before the meal being gathered to be part of it: that meal is complete, and read now.
    if (meal.length && meal[meal.length - 1].takenAt - takenAt > GROUP_GAP_MS) {
      if (!(await readMeal(meal))) return;
      meal = [];
    }
    try {
      // The phone's own check first: whatever is not a camera photo of food is done with here, and never leaves the phone.
      const photo = await cameraPhoto(ml, asset.id);
      if (photo) report.camera++;
      const score = photo ? await foodScoreOf(photo) : 0;
      if (photo && score > 0) {
        report.food++;
        meal.push({ id: asset.id, takenAt, score, ...photo });
      } else done[asset.id] = takenAt;
    } catch (err) {
      // Could not be looked at (not: looked at and found to be no meal), so it is tried again next time.
      report.error = reason(err);
    }
  }
  if (meal.length && !(await readMeal(meal))) return;
  note();
  set({ lastRun: { ...report } });
}

/** A photo taken with the phone's own camera, or null for a screenshot, a saved picture or a download. */
async function cameraPhoto(ml: MediaLibrary, id: string): Promise<{ uri: string; width: number; height: number } | null> {
  const asset = new ml.Asset(id);
  const info = await asset.getInfo();
  if (Platform.OS === 'android') {
    // The camera saves into DCIM; WhatsApp, downloads and screenshots go elsewhere.
    const path = decodeURIComponent(info.uri).toLowerCase();
    if (!path.includes('/dcim/') || path.includes('screenshot')) return null;
  } else {
    if ((await asset.getMediaSubtypes()).includes(ml.MediaSubtype.SCREENSHOT)) return null;
    // Only a camera writes its make into the photo; a picture saved from a chat has none.
    const exif = await asset.getExif();
    const tiff = (exif['{TIFF}'] ?? {}) as { Make?: string };
    if (!tiff.Make && !exif.Make) return null;
  }
  return { uri: info.uri, width: info.width, height: info.height };
}

/** How sure the phone is that a photo shows food, worked out on a small copy of it. */
async function foodScoreOf(photo: { uri: string; width: number; height: number }): Promise<number> {
  const context = ImageManipulator.manipulate(photo.uri);
  context.resize(photo.width >= photo.height ? { width: LABEL_SIDE } : { height: LABEL_SIDE });
  const small = await (await context.renderAsync()).saveAsync({ compress: 0.7, format: SaveFormat.JPEG });
  try {
    return foodScore(await foodLabeler!.label(small.uri));
  } finally {
    deleteAsync(small.uri, { idempotent: true }).catch(() => {});
  }
}

/** Sends the clearest photo of a meal to the AI. Null when it found no meal (a menu, or no food after all). */
async function read(best: Candidate, mealTimes: MealTimes): Promise<FoundMeal | null> {
  const mealType = mealOfTheMoment(mealTimes, new Date(best.takenAt));
  const file = await prepareMealPhoto(best);
  try {
    const result = await analyzeMeal({ type: 'image', imageBase64: file.base64, inputMethod: 'camera', mealType, autoScan: true });
    if (result.kind === 'menu' || !result.items.length) return null;
    await makeDirectoryAsync(FOLDER, { intermediates: true });
    const kept = `${FOLDER}${result.analysisId}.jpg`;
    await copyAsync({ from: file.uri, to: kept });
    return {
      id: result.analysisId,
      takenAt: best.takenAt,
      logDate: toYmd(new Date(best.takenAt)),
      mealType,
      photoUri: kept,
      analysisId: result.analysisId,
      items: result.items,
      seen: false,
    };
  } finally {
    deleteAsync(file.uri, { idempotent: true }).catch(() => {});
  }
}

/** Forgets what is now too old to matter, and clears away photos no longer needed. */
async function tidy(from: number) {
  const oldest = toYmd(new Date(from));
  const stale = state.found.filter(f => f.logDate < oldest);
  const checked = Object.fromEntries(Object.entries(state.checked).filter(([, takenAt]) => takenAt >= from));
  if (stale.length || Object.keys(checked).length !== Object.keys(state.checked).length) {
    set({ found: state.found.filter(f => f.logDate >= oldest), checked });
  }
  // Photos of meals that were opened to be changed, or skipped, once a day has passed.
  const inUse = new Set(state.found.map(f => f.photoUri));
  const files = await readDirectoryAsync(FOLDER).catch(() => [] as string[]);
  for (const name of files) {
    const uri = `${FOLDER}${name}`;
    if (inUse.has(uri)) continue;
    const info = await getInfoAsync(uri).catch(() => null);
    if (info?.exists && Date.now() - info.modificationTime * 1000 > 24 * 60 * 60_000) await deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}
