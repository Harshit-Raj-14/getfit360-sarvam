import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { Animated, Image, type ImageStyle, Modal, Pressable, type StyleProp, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T } from './T';

const MAX_ZOOM = 5;
const DOUBLE_TAP_ZOOM = 2.5;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Where the picture rests between gestures. */
class Rest {
  scale = 1;
  x = 0;
  y = 0;
  set(next: { scale: number; x: number; y: number }) {
    this.scale = next.scale;
    this.x = next.x;
    this.y = next.y;
  }
}

interface ViewerProps {
  uri: string;
  visible: boolean;
  onClose: () => void;
  /** Said to screen readers, e.g. "Photo of Amul butter". */
  label?: string;
}

/**
 * A photo on a dark full screen. Pinch or double-tap to zoom in, drag to move around while
 * zoomed, tap or the cross to close.
 */
export function PhotoViewer({ uri, visible, onClose, label }: ViewerProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      {/* Made anew at each opening, so it always starts with the whole picture. */}
      {visible && <Stage uri={uri} onClose={onClose} label={label} />}
    </Modal>
  );
}

function Stage({ uri, onClose, label }: Omit<ViewerProps, 'visible'>) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [scale] = useState(() => new Animated.Value(1));
  const [shift] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  const [at] = useState(() => new Rest());
  const [zoomed, setZoomed] = useState(false);

  const gesture = useMemo(() => {
    /** How far the picture may be dragged at a zoom before its edge would come into view. */
    const reach = (zoom: number) => ({ x: (width * (zoom - 1)) / 2, y: (height * (zoom - 1)) / 2 });

    const settle = (next: { scale: number; x: number; y: number }, animated: boolean) => {
      const max = reach(next.scale);
      at.set({ scale: next.scale, x: clamp(next.x, -max.x, max.x), y: clamp(next.y, -max.y, max.y) });
      setZoomed(at.scale > 1.01);
      if (!animated) {
        scale.setValue(at.scale);
        shift.setValue({ x: at.x, y: at.y });
        return;
      }
      Animated.parallel([
        Animated.spring(scale, { toValue: at.scale, useNativeDriver: true, bounciness: 0 }),
        Animated.spring(shift, { toValue: { x: at.x, y: at.y }, useNativeDriver: true, bounciness: 0 }),
      ]).start();
    };

    // Handled on the app's own thread: these move plain animated values.
    const pinch = Gesture.Pinch()
      .runOnJS(true)
      .onUpdate(e => scale.setValue(clamp(at.scale * e.scale, 0.8, MAX_ZOOM)))
      .onEnd(e => {
        const zoom = clamp(at.scale * e.scale, 1, MAX_ZOOM);
        settle({ scale: zoom, x: zoom === 1 ? 0 : at.x, y: zoom === 1 ? 0 : at.y }, true);
      });

    const pan = Gesture.Pan()
      .runOnJS(true)
      .minDistance(4)
      .onUpdate(e => {
        if (at.scale <= 1) return;
        const max = reach(at.scale);
        shift.setValue({
          x: clamp(at.x + e.translationX, -max.x, max.x),
          y: clamp(at.y + e.translationY, -max.y, max.y),
        });
      })
      .onEnd(e => {
        if (at.scale <= 1) return;
        settle({ scale: at.scale, x: at.x + e.translationX, y: at.y + e.translationY }, false);
      });

    const doubleTap = Gesture.Tap()
      .runOnJS(true)
      .numberOfTaps(2)
      .onEnd(() => settle(at.scale > 1 ? { scale: 1, x: 0, y: 0 } : { scale: DOUBLE_TAP_ZOOM, x: 0, y: 0 }, true));

    // One tap closes, unless it turns out to be the first of two.
    const tap = Gesture.Tap()
      .runOnJS(true)
      .requireExternalGestureToFail(doubleTap)
      .onEnd(() => (at.scale > 1 ? settle({ scale: 1, x: 0, y: 0 }, true) : onClose()));

    return Gesture.Simultaneous(pinch, pan, Gesture.Exclusive(doubleTap, tap));
  }, [width, height, scale, shift, at, onClose]);

  return (
    // Gestures inside a Modal need a root of their own.
    <GestureHandlerRootView style={styles.backdrop}>
        <GestureDetector gesture={gesture}>
          <Animated.View
            accessibilityRole="image"
            accessibilityLabel={label ?? 'Photo'}
            style={[styles.stage, { transform: [{ translateX: shift.x }, { translateY: shift.y }, { scale }] }]}
          >
            <Image source={{ uri }} style={styles.full} resizeMode="contain" />
          </Animated.View>
        </GestureDetector>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close photo"
          hitSlop={12}
          onPress={onClose}
          style={[styles.close, { top: insets.top + 12 }]}
        >
          <Ionicons name="close" size={22} color="#FFFFFF" />
        </Pressable>
        {!zoomed && (
          <View pointerEvents="none" style={[styles.hint, { bottom: insets.bottom + 20 }]}>
            <T v="caption" style={{ color: '#FFFFFF' }}>
              Pinch or double-tap to zoom
            </T>
          </View>
        )}
    </GestureHandlerRootView>
  );
}

interface ZoomableProps {
  uri: string;
  style?: StyleProp<ImageStyle>;
  resizeMode?: 'cover' | 'contain';
  /** What the photo shows, e.g. "Amul butter". */
  label?: string;
  onError?: () => void;
}

/** A photo that opens full screen, to be zoomed into, when tapped. */
export function ZoomableImage({ uri, style, resizeMode = 'cover', label, onError }: ZoomableProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={`${label ? `Photo of ${label}` : 'Photo'}. Tap to enlarge`}
        hitSlop={4}
        onPress={() => setOpen(true)}
        style={({ pressed }) => pressed && { opacity: 0.8 }}
      >
        <Image source={{ uri }} style={style} resizeMode={resizeMode} onError={onError} />
      </Pressable>
      <PhotoViewer uri={uri} visible={open} onClose={() => setOpen(false)} label={label ? `Photo of ${label}` : undefined} />
    </>
  );
}

// A photo viewer is dark in both themes, like the phone's own.
const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.94)' },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  full: { width: '100%', height: '100%' },
  close: {
    position: 'absolute',
    right: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: { position: 'absolute', alignSelf: 'center', paddingHorizontal: 12, height: 28, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.16)', justifyContent: 'center' },
});
