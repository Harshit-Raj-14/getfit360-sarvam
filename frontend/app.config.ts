import type { ConfigContext, ExpoConfig } from 'expo/config';

// app.json holds the app's settings; this adds the ones that depend on the build's environment.
//
// EXPO_PUBLIC_JOIN_HOST: the host of dietitian referral links (https://<host>/join/<code>), the
// server's JOIN_BASE_URL or PUBLIC_URL. Set, the build claims those links, so they open the
// app instead of the browser (the server must then serve the /.well-known files: APPLE_TEAM_ID,
// ANDROID_SHA256_CERTS). Empty, only getfit360://join/<code> opens the app.
//
// GOOGLE_MAPS_ANDROID_API_KEY, GOOGLE_MAPS_IOS_API_KEY: the keys for the live map on the run
// and walk screen (Google Cloud: "Maps SDK for Android" / "Maps SDK for iOS", each key
// restricted to this app). Built into the app, so a new key needs a new build. Without the
// Android key the app does not show the Google map on Android (it would crash there); without
// the iOS key, iPhones show Apple's map instead.
//
// WEB_BASE_URL: the folder of a site that a web build is served from ("/app"; build-guest.js).
export default ({ config }: ConfigContext): ExpoConfig => {
  const androidMapsKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY?.trim() || undefined;
  const iosMapsKey = process.env.GOOGLE_MAPS_IOS_API_KEY?.trim() || undefined;
  const baseUrl = process.env.WEB_BASE_URL?.trim();
  const withMaps: ExpoConfig = {
    ...(config as ExpoConfig),
    ...(baseUrl && { experiments: { ...config.experiments, baseUrl } }),
    plugins: [...(config.plugins ?? []), ['react-native-maps', { androidGoogleMapsApiKey: androidMapsKey, iosGoogleMapsApiKey: iosMapsKey }]],
    // Read by lib/liveMap.ts: whether this build can show Google's map.
    extra: { ...config.extra, googleMaps: { android: !!androidMapsKey, ios: !!iosMapsKey } },
  };

  const joinHost = process.env.EXPO_PUBLIC_JOIN_HOST?.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!joinHost) return withMaps;
  return {
    ...withMaps,
    ios: { ...withMaps.ios, associatedDomains: [...(withMaps.ios?.associatedDomains ?? []), `applinks:${joinHost}`] },
    android: {
      ...withMaps.android,
      intentFilters: [
        ...(withMaps.android?.intentFilters ?? []),
        {
          action: 'VIEW',
          autoVerify: true,
          data: [{ scheme: 'https', host: joinHost, pathPrefix: '/join' }],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
    },
  } as ExpoConfig;
};
