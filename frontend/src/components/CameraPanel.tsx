import { Ionicons } from '@expo/vector-icons';
import type { PermissionResponse } from 'expo';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, Easing, Linking, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, useTheme } from '@/theme';
import { Button, tap } from './Button';
import { T } from './T';

export type CameraMode = 'photo' | 'barcode';

interface Props {
  height: number;
  /** As tall as it is wide while taking a photo, whatever `height` says. A barcode is still scanned at `height`. */
  square?: boolean;
  mode: CameraMode;
  onModeChange: (mode: CameraMode) => void;
  /** A photo was taken; `uri` is the file on the device. */
  onPhoto: (photo: { uri: string; width: number; height: number }) => void;
  /** A product barcode was read. Called once per barcode until `busy` clears. */
  onBarcode: (code: string) => void;
  /** Opens the phone's gallery instead of taking a photo. Shown next to the shutter. */
  onGallery?: () => void;
  /** False when photos cannot be analysed (no AI configured): only barcodes are scanned then. */
  photos?: boolean;
  /** Shows a spinner over the preview and ignores the shutter and barcodes. */
  busy?: boolean;
  busyLabel?: string;
}

/** The barcodes printed on food packs. */
const PRODUCT_BARCODES = ['ean13', 'ean8', 'upc_a', 'upc_e'] as const;

// Why the camera came up blank right after it was first allowed, on Android:
// the phone has one camera service for the whole app, and when a camera view is thrown away
// it switches off *every* camera, not just its own. Throwing a view away happens a moment
// after it leaves the screen. So a camera view replaced by a new one (to "start it afresh")
// switches off the new one just after it came on: it has already said it is ready, and the
// picture stays blank until the page is left and come back to. The question "Allow camera?"
// made the panel do exactly that (the app goes behind the question and comes back).
// So the camera view is put on the screen once and never replaced while the page shows: it
// is restarted in place (paused and resumed), and the phone itself pauses it while the app
// is behind something.

/**
 * How long the preview gets to start before it is restarted in place, and how many times. A
 * phone can take a couple of seconds to open its camera the first time; restarting sooner than
 * that only interrupts a camera that was about to come up.
 */
const RESTART_AFTER_MS = 2500;
const MAX_RESTARTS = 3;
/** The pause between the app being in front with the camera allowed and the camera being put on the screen. */
const SETTLE_MS = 300;
/** While the camera permission is not known yet, it is read again this often, this many times. */
const PERMISSION_RETRY_MS = 700;
const PERMISSION_TRIES = 10;

/**
 * The camera permission as last read, kept for the app's whole run. A panel made afresh
 * (the page opened again, or put back as the app returns from the "Allow camera?" question)
 * starts from it instead of an empty box while it reads the permission again.
 */
let lastKnown: PermissionResponse | null = null;

// Drawn over live video, so these stay the same in light and dark themes.
const WHITE = '#FFFFFF';
const INK = '#14201B';
const GLASS = 'rgba(12,20,16,0.55)';
const SHADE = 'rgba(0,0,0,0.38)';

/** A live camera for the top of the log screen: take a photo of a meal or a menu, or scan a pack's barcode. */
export function CameraPanel({ height, square, mode: wanted, onModeChange, onPhoto, onBarcode, onGallery, photos = true, busy, busyLabel }: Props) {
  const mode: CameraMode = photos ? wanted : 'barcode';
  const { c } = useTheme();
  const [read, requestPermission, recheckPermission] = useCameraPermissions();
  // The last answer known, while a panel made afresh is still reading it: see `lastKnown`.
  const permission = read ?? lastKnown;
  useEffect(() => {
    if (read) lastKnown = read;
  }, [read]);
  /** How many times the camera has been restarted in place since it was put on the screen. */
  const [restarts, setRestarts] = useState(0);
  const [asking, setAsking] = useState(false);
  const camera = useRef<CameraView>(null);
  const [focused, setFocused] = useState(true);
  /** False while the app is behind something else: the phone's permission question, its settings, another app. */
  const [appActive, setAppActive] = useState(AppState.currentState !== 'background');
  /** The camera is on the screen only while this is true. */
  const [live, setLive] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [taking, setTaking] = useState(false);
  const [torch, setTorch] = useState(false);
  /** Over the whole screen instead of in its place on the page. */
  const [full, setFull] = useState(false);
  const insets = useSafeAreaInsets();
  const lastCode = useRef<string | null>(null);

  // The camera is released while another screen is on top.
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      lastCode.current = null;
      return () => {
        setFocused(false);
        // The next time this screen shows, the camera starts from scratch.
        setReady(false);
        setRestarts(0);
        setTorch(false);
        setFull(false);
      };
    }, []),
  );

  const granted = permission?.granted === true;
  /** Whether the camera may be on the screen at all: allowed, and this page is the one showing. */
  const allowed = granted && focused;

  // Put on the screen the first time the app is in front with the camera allowed, after a
  // short pause; taken off only when the page is left or the camera is no longer allowed.
  // While the app is behind something (the "Allow camera?" question, settings, another app)
  // it stays: the phone pauses it and starts it again by itself. See the note at the top.
  useEffect(() => {
    if (!allowed) return;
    return () => {
      setLive(false);
      setReady(false);
    };
  }, [allowed]);
  useEffect(() => {
    if (!allowed || live || !appActive) return;
    // A browser has no such question in front of the page, so there is nothing to wait for.
    const timer = setTimeout(
      () => {
        setRestarts(0);
        setLive(true);
      },
      Platform.OS === 'web' ? 0 : SETTLE_MS,
    );
    return () => clearTimeout(timer);
  }, [allowed, appActive, live]);

  /** Starts the camera again without replacing it, which would switch it off: see the note at the top. */
  const restart = useCallback(() => {
    const view = camera.current;
    setRestarts(n => n + 1);
    if (!view) return;
    view
      .pausePreview()
      .then(() => view.resumePreview())
      .catch(() => {});
  }, []);

  // A camera that still has not reported ready after a good while is restarted, a few times at most.
  useEffect(() => {
    // A browser asks its own question and takes as long as the user does to answer it.
    if (Platform.OS === 'web' || !live || !appActive || ready || failed || restarts >= MAX_RESTARTS) return;
    const timer = setTimeout(restart, RESTART_AFTER_MS);
    return () => clearTimeout(timer);
  }, [live, appActive, ready, failed, restarts, restart]);

  // Still not known: the read right after the phone's "Allow camera?" question can go
  // unanswered, which left an empty box until the page was left and opened again. Read again.
  useEffect(() => {
    if (permission) return;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      recheckPermission().catch(() => {});
      if (tries >= PERMISSION_TRIES) clearInterval(timer);
    }, PERMISSION_RETRY_MS);
    return () => clearInterval(timer);
  }, [permission, recheckPermission]);

  // Coming back to the front: from the permission question, or from the phone's settings,
  // where the camera may just have been allowed.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      setAppActive(state === 'active');
      if (state === 'active') recheckPermission().catch(() => {});
    });
    return () => sub.remove();
  }, [recheckPermission]);

  async function turnOn() {
    setAsking(true);
    try {
      const result = await requestPermission();
      lastKnown = result;
      // The camera itself starts once the question is off the screen: see `shouldRun` above.
      if (result.granted) setFailed(false);
    } finally {
      setAsking(false);
    }
  }

  function retry() {
    setFailed(false);
    setReady(false);
    // Put back on the screen after the usual pause, well after the one that failed was thrown away.
    setLive(false);
  }

  /**
   * Moves the camera between its place on the page and the whole screen. The view cannot be
   * carried across: it is taken off here, and put on over there after the usual pause, well
   * after this one was thrown away (see the note at the top).
   */
  function showFull(on: boolean) {
    setFull(on);
    setReady(false);
    setRestarts(0);
    setLive(false);
  }

  async function shoot() {
    if (!camera.current || taking || busy) return;
    tap();
    setTaking(true);
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.8 });
      // The light was for taking the picture. Once it is taken the camera is held still while
      // the photo is read, with no way to reach the switch, so the light goes off by itself.
      setTorch(false);
      // What happens to the photo is shown on the page, so the page comes back.
      if (photo && full) showFull(false);
      if (photo) onPhoto(photo);
    } catch {
      setFailed(true);
    } finally {
      setTaking(false);
    }
  }

  const frame = [styles.frame, square && mode === 'photo' ? styles.square : { height }, { backgroundColor: c.surfaceAlt }];
  // Over the whole screen the controls keep clear of the status bar and the home bar.
  const edge = full ? insets : { top: 0, bottom: 0 };

  if (!permission) {
    return (
      <View style={[frame, styles.centered]}>
        <ActivityIndicator color={c.textMuted} />
      </View>
    );
  }

  if (!permission.granted || failed) {
    return (
      <View style={[frame, styles.centered, { borderWidth: 1.5, borderColor: c.border, borderStyle: 'dashed' }]}>
        <View style={[styles.offIcon, { backgroundColor: c.brandSoft }]}>
          <Ionicons name="camera" size={24} color={c.brand} />
        </View>
        <T v="small" color="textMuted" center>
          {failed
            ? "The camera couldn't start. You can still choose a photo below."
            : permission.canAskAgain
              ? photos
                ? 'Take a photo of your meal or a menu, or scan a pack.'
                : 'Scan the barcode on a pack to add it.'
              : 'Allow camera access for GetFit 360 in your phone settings to take photos here.'}
        </T>
        {failed ? (
          <Button title="Try again" small variant="secondary" onPress={retry} />
        ) : permission.canAskAgain ? (
          <Button title="Turn on camera" small onPress={turnOn} loading={asking} />
        ) : (
          <Button title="Open settings" small variant="secondary" onPress={() => Linking.openSettings().catch(() => {})} />
        )}
      </View>
    );
  }

  const working = busy || taking;
  // Still coming up. After the last restart the preview is shown whatever it reports.
  const starting = Platform.OS !== 'web' && !ready && (!live || restarts < MAX_RESTARTS);
  // Some phones show the picture without ever saying the camera is ready. Once the restarts
  // are used up the shutter works anyway; if the camera really is not there, taking the photo
  // fails and the "Try again" message is shown.
  const canShoot = ready || (live && !starting);

  const panel = (
    <View style={full ? styles.full : frame}>
      {live && (
        <CameraView
          ref={camera}
          style={StyleSheet.absoluteFill}
          facing="back"
          // Off whenever the camera is held still at work (a barcode being looked up, a photo being read).
          enableTorch={torch && !busy}
          // iOS only; on Android the phone pauses the camera by itself while the app is behind something.
          active={appActive}
          onCameraReady={() => setReady(true)}
          // A failed start is retried before the user is told about it.
          onMountError={() => (restarts < MAX_RESTARTS ? restart() : setFailed(true))}
          barcodeScannerSettings={{ barcodeTypes: [...PRODUCT_BARCODES] }}
          onBarcodeScanned={
            mode === 'barcode' && !working
              ? ({ data }) => {
                  if (data === lastCode.current) return;
                  lastCode.current = data;
                  tap();
                  if (full) showFull(false);
                  onBarcode(data);
                }
              : undefined
          }
        />
      )}

      {/* Shading at the top and bottom keeps the controls readable over any picture. */}
      <View pointerEvents="none" style={[styles.shade, styles.shadeTop, { height: 54 + edge.top }]} />
      <View pointerEvents="none" style={[styles.shade, styles.shadeBottom, { height: 84 + edge.bottom }]} />

      {starting && !working && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.centered]}>
          <ActivityIndicator color={c.textMuted} />
          <T v="caption" color="textMuted">
            Starting the camera…
          </T>
        </View>
      )}

      {!working && !starting && <Viewfinder mode={mode} accent={c.calories} top={edge.top} bottom={edge.bottom} />}

      <View style={[styles.top, { top: 10 + edge.top }]}>
        {photos ? (
          <View style={styles.switch}>
            {(['photo', 'barcode'] as const).map(m => (
              <Pressable
                key={m}
                accessibilityRole="button"
                accessibilityState={{ selected: mode === m }}
                accessibilityLabel={m === 'photo' ? 'Photo of a meal or menu' : 'Scan a barcode'}
                onPress={() => {
                  tap();
                  lastCode.current = null;
                  onModeChange(m);
                }}
                style={[styles.switchItem, mode === m && { backgroundColor: WHITE }]}
              >
                <Ionicons name={m === 'photo' ? 'restaurant' : 'barcode-outline'} size={14} color={mode === m ? INK : WHITE} />
                <T v="caption" style={{ color: mode === m ? INK : WHITE }}>
                  {m === 'photo' ? 'Meal or menu' : 'Barcode'}
                </T>
              </Pressable>
            ))}
          </View>
        ) : (
          <View />
        )}
        {Platform.OS !== 'web' && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={torch ? 'Turn the light off' : 'Turn the light on'}
            hitSlop={8}
            onPress={() => {
              tap();
              setTorch(on => !on);
            }}
            style={[styles.round, { backgroundColor: torch ? WHITE : GLASS }]}
          >
            <Ionicons name={torch ? 'flash' : 'flash-outline'} size={17} color={torch ? INK : WHITE} />
          </Pressable>
        )}
      </View>

      {working ? (
        <View style={[StyleSheet.absoluteFill, styles.centered, { backgroundColor: 'rgba(0,0,0,0.5)' }]}>
          <ActivityIndicator color={WHITE} />
          {busyLabel && (
            <T v="label" style={{ color: WHITE }}>
              {busyLabel}
            </T>
          )}
        </View>
      ) : (
        <View style={[styles.bottom, { bottom: 10 + edge.bottom }]}>
          <View style={styles.side}>
            {mode === 'photo' && onGallery && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Choose a photo from your gallery"
                hitSlop={8}
                onPress={() => {
                  tap();
                  if (full) showFull(false);
                  onGallery();
                }}
                style={[styles.round, { backgroundColor: GLASS }]}
              >
                <Ionicons name="images-outline" size={18} color={WHITE} />
              </Pressable>
            )}
          </View>

          {mode === 'photo' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Take photo"
              disabled={!canShoot}
              onPress={shoot}
              style={({ pressed }) => [styles.shutter, { opacity: !canShoot ? 0.5 : 1, transform: [{ scale: pressed ? 0.92 : 1 }] }]}
            >
              <View style={[styles.shutterInner, { backgroundColor: c.calories }]}>
                <Ionicons name="camera" size={20} color={WHITE} />
              </View>
            </Pressable>
          ) : (
            <View style={styles.hint}>
              <T v="caption" style={{ color: WHITE }}>
                Line up the barcode inside the frame
              </T>
            </View>
          )}

          <View style={styles.side}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={full ? 'Make the camera small again' : 'Open the camera on the whole screen'}
              hitSlop={8}
              onPress={() => {
                tap();
                showFull(!full);
              }}
              style={[styles.round, { backgroundColor: GLASS }]}
            >
              <Ionicons name={full ? 'contract-outline' : 'expand-outline'} size={18} color={WHITE} />
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );

  if (!full) return panel;
  return (
    <>
      {/* Keeps the camera's place on the page while it is over the whole screen. */}
      <View style={frame} />
      <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => showFull(false)}>
        {panel}
      </Modal>
    </>
  );
}

/**
 * The guide drawn over the picture: four corner marks around the plate, or a wide frame
 * with a moving line when scanning a barcode. `top` and `bottom` are what the controls are
 * moved in by when the camera is over the whole screen.
 */
function Viewfinder({ mode, accent, top, bottom }: { mode: CameraMode; accent: string; top: number; bottom: number }) {
  const [sweep] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (mode !== 'barcode') return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(sweep, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(sweep, { toValue: 0, duration: 1300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [mode, sweep]);

  const corner = (position: object, edges: object) => <View style={[styles.corner, position, edges]} />;
  const barcode = mode === 'barcode';

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.finderWrap]}>
      <View style={barcode ? styles.finderBarcode : [styles.finderPhoto, { top: 58 + top, bottom: 88 + bottom }]}>
        {corner({ top: 0, left: 0 }, { borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 14 })}
        {corner({ top: 0, right: 0 }, { borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 14 })}
        {corner({ bottom: 0, left: 0 }, { borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 14 })}
        {corner({ bottom: 0, right: 0 }, { borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 14 })}
        {barcode && (
          <Animated.View
            style={[
              styles.sweep,
              { backgroundColor: accent, transform: [{ translateY: sweep.interpolate({ inputRange: [0, 1], outputRange: [6, BARCODE_FRAME_HEIGHT - 8] }) }] },
            ]}
          />
        )}
      </View>
    </View>
  );
}

const BARCODE_FRAME_HEIGHT = 96;

const styles = StyleSheet.create({
  frame: { borderRadius: radius.lg, overflow: 'hidden' },
  // The cap keeps it on the screen of a tablet or a browser window.
  square: { width: '100%', maxWidth: 480, aspectRatio: 1, alignSelf: 'center' },
  full: { flex: 1, backgroundColor: '#000000' },
  centered: { alignItems: 'center', justifyContent: 'center', gap: 10, padding: 20 },
  offIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  shade: { position: 'absolute', left: 0, right: 0, backgroundColor: SHADE },
  shadeTop: { top: 0, height: 54 },
  shadeBottom: { bottom: 0, height: 84 },
  top: { position: 'absolute', top: 10, left: 10, right: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switch: { flexDirection: 'row', padding: 3, borderRadius: 18, backgroundColor: GLASS },
  switchItem: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 30, borderRadius: 15 },
  round: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  bottom: { position: 'absolute', bottom: 10, left: 14, right: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  side: { width: 40, alignItems: 'center' },
  shutter: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 3,
    borderColor: WHITE,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  shutterInner: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  hint: { paddingHorizontal: 14, height: 32, borderRadius: 16, backgroundColor: GLASS, justifyContent: 'center' },
  finderWrap: { alignItems: 'center', justifyContent: 'center' },
  // Leaves room for the mode switch above and the shutter below.
  finderPhoto: { position: 'absolute', top: 58, bottom: 88, left: 34, right: 34 },
  finderBarcode: { width: '74%', height: BARCODE_FRAME_HEIGHT },
  corner: { position: 'absolute', width: 26, height: 26, borderColor: WHITE },
  sweep: { position: 'absolute', left: 8, right: 8, height: 2, borderRadius: 1, opacity: 0.95 },
});
