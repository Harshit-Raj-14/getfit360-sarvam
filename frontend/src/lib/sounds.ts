import type { AudioPlayer } from 'expo-audio';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { AppState, Platform } from 'react-native';

// The gulp heard when water is logged. It has to land on the tap itself, so nothing is left
// to do at that moment but start it: the players are made when the app opens, each one
// loaded, rewound and waiting. Rewinding a player takes a moment on Android, and doing it
// on the tap is what made the gulp come late. So there is more than one player, a tap takes
// one that is already at its start, and the one that just played rewinds afterwards.
//
// A phone also puts its sound output to sleep a few seconds after the last sound, and the
// start of the next sound is lost while it wakes up (Bluetooth headphones lose the most).
// The gulp is short enough to be lost whole, which is why the first tap was silent and the
// ones right after it were not. So while a water button is on the screen, a silent player
// runs on a loop and keeps the output awake. It plays a recording of silence at full volume,
// not the gulp at volume 0: a player turned all the way down counts as muted, and some
// phones let the output sleep through it.

const PLAYERS = 3;
let players: AudioPlayer[] | null = null;
/** Players that have played and are not back at their start yet. */
const rewinding = new Set<AudioPlayer>();
/** Plays silence on a loop to keep the phone's sound output awake. */
let keeper: AudioPlayer | null = null;
/** Settled once the app's sound settings are in place: nothing plays before then. */
let modeSet: Promise<void> = Promise.resolve();
let next = 0;
let lastPlayed = 0;

/**
 * Gets the gulp ready before it is wanted.
 * The sound module is loaded here rather than at the top: a build made before it was added
 * has no such module, and must still log the water.
 */
export function loadGulp(): void {
  if (players) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const audio: typeof import('expo-audio') = require('expo-audio');
    // A phone on silent stays silent, and music already playing carries on.
    modeSet = audio.setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => {});
    const gulp = require('../../assets/sounds/gulp.wav');
    players = Array.from({ length: PLAYERS }, () => {
      const player = audio.createAudioPlayer(gulp);
      // Back to the start as soon as it has played, so it is ready for a later tap.
      // Paused first: a player that is still "playing" at its end starts over when rewound,
      // and the gulp would then repeat for ever.
      player.addListener('playbackStatusUpdate', status => {
        if (!status.didJustFinish) return;
        player.pause();
        player
          .seekTo(0)
          .catch(() => {})
          .then(() => rewinding.delete(player));
      });
      return player;
    });
    // Only phones put their sound output to sleep. A browser does not, and it refuses any sound
    // before the page has been touched: the silence would start as the screen opens, be refused,
    // and fail where nothing can catch it. So on the web there is no keeper.
    if (Platform.OS !== 'web') {
      keeper = audio.createAudioPlayer(require('../../assets/sounds/silence.wav'));
      keeper.loop = true;
    }
  } catch {
    // No sound on this build.
    players = [];
  }
}

/** How long the output is kept awake after a water button shows or the gulp plays. */
const AWAKE_MS = 60_000;
/** Water buttons on the screen now. */
let holders = 0;
let sleepTimer: ReturnType<typeof setTimeout> | null = null;

function keepAwake() {
  if (!keeper || holders === 0) return;
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = setTimeout(letSleep, AWAKE_MS);
  const silent = keeper;
  modeSet
    .then(() => {
      if (holders === 0 || sleepTimer === null || silent.playing) return;
      silent.play();
    })
    .catch(() => {});
}

function letSleep() {
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = null;
  try {
    keeper?.pause();
  } catch {
    // Only a nicety.
  }
}

/**
 * For a screen with a water button: keeps the phone's sound output awake while the screen is
 * showing (for a minute at a time, renewed by every gulp), so the very first tap is heard.
 */
export function useGulpReady() {
  useFocusEffect(
    useCallback(() => {
      loadGulp();
      holders++;
      keepAwake();
      const sub = AppState.addEventListener('change', state => (state === 'active' ? keepAwake() : letSleep()));
      return () => {
        sub.remove();
        holders = Math.max(0, holders - 1);
        if (holders === 0) letSleep();
      };
    }, []),
  );
}

/**
 * Plays the gulp. Called as the finger goes down on the button, not when it lifts and not
 * when the server has answered, so the sound is with the touch. It is only a nicety, so any
 * failure is silent.
 */
export function playGulp() {
  try {
    loadGulp();
    if (!players?.length) return;
    lastPlayed = Date.now();
    // One that is at its start and can simply begin; failing that, the next in turn, rewound first.
    let player = players.find(p => !rewinding.has(p) && !p.playing);
    if (!player) {
      player = players[next++ % players.length];
      player.seekTo(0).catch(() => {});
    }
    rewinding.add(player);
    player.volume = 1;
    player.play();
    keepAwake();
  } catch {
    // Logging the water matters more than the sound.
  }
}

/** How long after a button's own gulp the saving of the water keeps quiet. */
const JUST_PLAYED_MS = 1500;

/**
 * The gulp for where the water is saved, which every way of logging goes through. A button
 * that already played it on the way down is not answered with a second one.
 */
export function playGulpIfQuiet() {
  if (Date.now() - lastPlayed > JUST_PLAYED_MS) playGulp();
}

/**
 * Rings the call-style reminder's tone on a loop while the call screen is up. Returns the
 * function that stops it. A phone on silent stays silent; the buzzing carries on regardless.
 */
export function startRingtone(): () => void {
  let player: AudioPlayer | null = null;
  let stopped = false;
  try {
    loadGulp();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const audio: typeof import('expo-audio') = require('expo-audio');
    player = audio.createAudioPlayer(require('../../assets/sounds/alarm.wav'));
    player.loop = true;
    const ringing = player;
    modeSet.then(() => !stopped && ringing.play()).catch(() => {});
  } catch {
    // No sound on this build: the call still buzzes.
  }
  return () => {
    stopped = true;
    try {
      player?.pause();
      player?.remove();
    } catch {
      // Already gone.
    }
  };
}
