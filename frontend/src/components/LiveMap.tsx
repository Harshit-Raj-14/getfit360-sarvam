import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import MapView, { Marker, type MapStyleElement, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import type { RunPoint } from '@/api/types';
import { tap } from '@/components/Button';
import { START_COLOR } from '@/components/RouteLine';
import { useTheme } from '@/theme';

// The live map on the run and walk screen: a real map that can be dragged, pinched and
// turned, with the route drawn on it as it grows. It follows the user until they move it
// themselves; the button in its corner brings it back to them and it follows again.
//
// It is Google's map, with its key built into the app (app.config.ts): a build without the
// Android key cannot show it on Android at all, and iPhones without the iOS key are shown
// Apple's map instead. Whether it is used is also the server's to say (useMapStatus).

/** What is under the route on the live map. */
export type LiveLook = 'streets' | 'quiet' | 'satellite';

const keys = (Constants.expoConfig?.extra?.googleMaps ?? {}) as { android?: boolean; ios?: boolean };
/** Whether this build of the app can show the live map at all. */
export const liveMapBuilt = Platform.OS === 'android' ? keys.android === true : Platform.OS === 'ios';
/** On an iPhone without Google's key, Apple's map is shown: it has no style to hide names with. */
const google = Platform.OS === 'android' || keys.ios === true;

/** The street map without any names on it: no streets, places, parks or areas named, no shop icons. */
const NO_NAMES: MapStyleElement[] = [
  { elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
];

/** How close the map is when it first opens and when it comes back to the user. */
const NEAR_ZOOM = 17;
/** Coming back to the user never leaves the map further out than this. */
const BACK_MIN_ZOOM = 15;

interface Props {
  /** The route so far, split where it was paused (`seg`). */
  points: RunPoint[];
  /** Where the user is now. */
  here: { lat: number; lng: number } | null;
  look: LiveLook;
  color: string;
  /** Room taken at the top of the map by the buttons drawn over it. */
  topInset: number;
  style?: StyleProp<ViewStyle>;
}

export function LiveMap({ points, here, look, color, topInset, style }: Props) {
  const { c, isDark } = useTheme();
  const map = useRef<MapView>(null);
  /** The map keeps the user in the middle until it is moved by hand. */
  const [following, setFollowing] = useState(true);
  /** Where the map opened: the camera follows from there, so this is never changed. */
  const [centre] = useState(() => here ?? points[points.length - 1] ?? null);

  // Following: each new position is moved to, at the zoom the user left the map at.
  useEffect(() => {
    if (!following || !here) return;
    map.current?.animateCamera({ center: { latitude: here.lat, longitude: here.lng } }, { duration: 600 });
  }, [following, here]);

  async function backToMe() {
    tap();
    setFollowing(true);
    if (!here) return;
    const camera = await map.current?.getCamera().catch(() => null);
    const zoom = Math.max(camera?.zoom ?? NEAR_ZOOM, BACK_MIN_ZOOM);
    map.current?.animateCamera({ center: { latitude: here.lat, longitude: here.lng }, zoom, heading: 0 }, { duration: 500 });
  }

  const lines = useMemo(() => {
    const out: { latitude: number; longitude: number }[][] = [];
    points.forEach((p, i) => {
      const at = { latitude: p.lat, longitude: p.lng };
      if (i === 0 || points[i - 1].seg !== p.seg) out.push([at]);
      else out[out.length - 1].push(at);
    });
    return out;
  }, [points]);
  const start = points[0];

  if (!centre) return null;

  return (
    <View style={style}>
      <MapView
        ref={map}
        style={StyleSheet.absoluteFill}
        provider={google ? PROVIDER_GOOGLE : undefined}
        initialCamera={{ center: { latitude: centre.lat, longitude: centre.lng }, zoom: NEAR_ZOOM, heading: 0, pitch: 0, altitude: 1000 }}
        mapType={look === 'satellite' ? 'satellite' : google ? 'standard' : look === 'quiet' ? 'mutedStandard' : 'standard'}
        customMapStyle={google && look === 'quiet' ? NO_NAMES : undefined}
        showsPointsOfInterests={look === 'streets'}
        userInterfaceStyle={isDark ? 'dark' : 'light'}
        showsUserLocation
        // The button below does this, and sits where the panel does not cover it.
        showsMyLocationButton={false}
        showsCompass
        toolbarEnabled={false}
        pitchEnabled={false}
        // The buttons along the top are drawn over the map: its own controls keep clear of them.
        mapPadding={{ top: topInset, right: 0, bottom: 0, left: 0 }}
        // Any drag, pinch or turn by hand: the map stays where the user put it.
        onTouchMove={() => following && setFollowing(false)}
      >
        {lines.map((line, i) =>
          line.length > 1 ? <Polyline key={i} coordinates={line} strokeColor={color} strokeWidth={6} lineCap="round" lineJoin="round" /> : null,
        )}
        {start && (
          <Marker coordinate={{ latitude: start.lat, longitude: start.lng }} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
            <View style={[styles.start, { borderColor: c.surface }]} />
          </Marker>
        )}
      </MapView>

      {!following && here && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to your location"
          hitSlop={8}
          onPress={backToMe}
          style={({ pressed }) => [styles.back, { backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 }]}
        >
          <Ionicons name="locate" size={22} color={c.brand} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  start: { width: 16, height: 16, borderRadius: 8, borderWidth: 3, backgroundColor: START_COLOR },
  back: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
});
