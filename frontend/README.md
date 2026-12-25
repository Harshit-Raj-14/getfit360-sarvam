# GetFit 360 — App

React Native + Expo (SDK 57) + TypeScript, using Expo Router.

## Run

Needs Node 20.19 or newer (Expo SDK 57 does not start on Node 18).

```bash
npm install
cp .env.example .env
npm run web        # in the browser
npm run android    # emulator or device
npm run typecheck
npm run lint
```

Out of the box `.env` has `EXPO_PUBLIC_MOCK=all`: the whole app runs against an in-app mock,
no server needed. "Continue with Google" signs straight in and data is kept on the device.

## Talking to the real server

`EXPO_PUBLIC_MOCK` lists the features served by the mock. Leave it empty to use the server
for everything.

```
EXPO_PUBLIC_MOCK=
EXPO_PUBLIC_API_URL=/api/v1
```

`/api/v1` means "through the dev server": `metro.config.js` forwards `/api/*` to the API on
this computer (port 8080), so a phone in Expo Go reaches it over the same connection it
loaded the app from, with no LAN address or firewall rule. A full address
(`http://localhost:8080/api/v1`, or a deployed API) is used as it is.

Restart `expo start` after changing `.env`. If one server feature misbehaves, put its name back
in `EXPO_PUBLIC_MOCK` to keep working on the rest.

Water reminders are local notifications scheduled on the phone from the saved settings
(`src/lib/reminders.ts`); they do not run in the browser. The server's end-of-day push needs an
EAS project id in `app.json` (`extra.eas.projectId`) before the app can register a push token.
The app is not linked to an EAS project now, so that push is off until one is linked (`eas init`).

Sign-in is one "email or phone number" box (a code is sent, for new and returning users
alike) with "Continue with Google" under it (no code; a new account goes to onboarding, a
returning one home). The server's `GET /auth/methods` decides which of these are shown.

The session lasts until the user signs out or removes the app: only the refresh token is kept
on the phone (`src/api/client.ts`), and nothing but the server rejecting it signs the user out.

Google sign-in needs:

1. A development build (`npx expo run:android`); the Google module is not in Expo Go and
   there is no Google sign-in on web.
2. `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` in `.env` (set) and, for iOS, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`.
   The same IDs go in the server's `GOOGLE_CLIENT_IDS`.
3. An Android OAuth client in Google Cloud for package `com.getfit360.app` + the build's SHA-1.
4. For iOS: add the plugin to `app.json`:
   `["@react-native-google-signin/google-signin", { "iosUrlScheme": "com.googleusercontent.apps.<ios-client-id>" }]`

## Structure

```
src/app/            screens (Expo Router). (auth) sign-in, onboarding, (tabs), log/, plans/, exercise/,
                    ratings/, goals, weight, water, reminders, call (the call-style water reminder),
                    report, profile
src/api/client.ts   fetch wrapper: bearer token, refresh on expiry, error shape
src/api/types.ts    wire types
src/api/mock/       in-app stand-in for server features, path for path
src/auth/           session state and the account-status gate
src/hooks/          one data hook per endpoint (TanStack Query)
src/components/     shared UI
src/lib/            units, dates, nutrition maths, meal draft, activity calories (exercise.ts),
                    offline outbox (offline.ts)
src/theme/          colours (light + dark), spacing
```

Adding a screen: a file in `src/app/`, its data hook in `src/hooks/queries.ts`, and (until the
server has it) a route in `src/api/mock/index.ts`.

## Offline

Answers from the server are kept on the phone (a persisted TanStack Query cache), so screens
open with the last saved data. Logging a meal, water, an activity or a weight while offline
goes into an outbox (`src/lib/offline.ts`) and is sent in order when the phone is back
online. Everything else needs a connection.

## Not done yet

- Voice (`src/hooks/useSpeech.ts`, `src/components/CoachReply.tsx`) records with `expo-audio` and
  needs the server. It has not been tried on a phone yet; an installed app needs a new build for it.
- The app has only been run against the mock, never end to end against the server.
- The camera, barcode scanning, menu photos and offline use have not been tried on a phone.
- Steps are typed in; reading them from the phone needs a development build.
