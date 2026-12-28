import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

// The voice the coach answers in, when the user has recorded one. It stays on this device and
// goes to the server only with a meal the coach is to answer, where Sarvam's voice cloning
// speaks like it. Nothing is kept there.

export interface VoiceClip {
  audioBase64: string;
  mediaType: string;
}

const KEY = 'af.coachVoice.v1';
let clip: VoiceClip | null = null;
const listeners = new Set<() => void>();

function apply(next: VoiceClip | null) {
  clip = next;
  listeners.forEach(l => l());
}

const ready = AsyncStorage.getItem(KEY)
  .then(saved => {
    if (saved && !clip) apply(JSON.parse(saved) as VoiceClip);
  })
  .catch(() => {});

export async function saveCoachVoice(next: VoiceClip) {
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
  apply(next);
}

export async function removeCoachVoice() {
  await AsyncStorage.removeItem(KEY).catch(() => {});
  apply(null);
}

export async function coachVoice(): Promise<VoiceClip | null> {
  await ready;
  return clip;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useHasCoachVoice = () => useSyncExternalStore(subscribe, () => clip !== null, () => clip !== null);
