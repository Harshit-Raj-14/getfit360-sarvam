import { AudioModule, IOSOutputFormat, type RecordingOptions, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { transcribeSpeech } from '@/hooks/queries';
import { fileAsBase64 } from '@/lib/photo';

// Records what the user says and sends it to the server, where Sarvam's Saaras turns it into
// words. It works out the language by itself, so nobody has to choose one.

/** Saaras takes up to 30 seconds at a time. */
const MAX_MS = 28_000;
/** Shorter than this is a slip of the finger, not a meal. */
const MIN_MS = 500;
/** One channel is enough for a voice, and keeps the upload small. */
const RECORDING = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64_000, web: { mimeType: 'audio/webm', bitsPerSecond: 64_000 } };
const TYPES = ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/mpeg'];

const supported = Platform.OS !== 'web' || (typeof navigator !== 'undefined' && !!navigator.mediaDevices && typeof MediaRecorder !== 'undefined');

/** Sounds play as before once the microphone is off (see lib/sounds.ts). */
const microphoneOff = () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => {});

/** How something is recorded, and for how long. */
interface Clip {
  recording: RecordingOptions;
  /** What a phone records in. A browser says so itself. */
  phoneType: string;
  minMs: number;
  maxMs: number;
}
const SPEECH: Clip = { recording: RECORDING, phoneType: 'audio/mp4', minMs: MIN_MS, maxMs: MAX_MS };
/** A voice to speak in: voice cloning takes up to 15 seconds, and cannot read a phone's usual m4a file. */
export const VOICE_CLIP: Clip = {
  recording: {
    ...RECORDING,
    extension: Platform.OS === 'ios' ? '.wav' : '.aac',
    sampleRate: 16_000,
    android: { outputFormat: 'aac_adts', audioEncoder: 'aac' },
    ios: { ...RecordingPresets.HIGH_QUALITY.ios, outputFormat: IOSOutputFormat.LINEARPCM },
  },
  phoneType: Platform.OS === 'ios' ? 'audio/wav' : 'audio/aac',
  minMs: 6_000,
  maxMs: 14_000,
};

interface Options {
  /** Turns the recording into words: as they were said, unless told otherwise. */
  write?: typeof transcribeSpeech;
  /** Shown when the microphone was only touched. */
  hint?: string;
  clip?: Clip;
}

export function useSpeech(
  onText: (text: string, language: string | null) => void,
  { write = transcribeSpeech, hint = 'Tap the microphone, say what you ate, then tap again.', clip = SPEECH }: Options = {},
) {
  const recorder = useAudioRecorder(clip.recording);
  const [listening, setListening] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const startedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handler = useRef(onText);
  useEffect(() => {
    handler.current = onText;
  }, [onText]);

  const stop = useCallback(async () => {
    // Zero when nothing is being recorded: the time limit and a tap can both ask to stop.
    if (!startedAt.current) return;
    const lasted = Date.now() - startedAt.current;
    startedAt.current = 0;
    if (timer.current) clearTimeout(timer.current);
    setListening(false);
    setWorking(true);
    try {
      await recorder.stop();
      await microphoneOff();
      if (lasted < clip.minMs || !recorder.uri) return setError(hint);
      let mediaType = clip.phoneType;
      if (Platform.OS === 'web') {
        const type = (await (await fetch(recorder.uri)).blob()).type.split(';')[0];
        mediaType = TYPES.includes(type) ? type : 'audio/webm';
      }
      const { text, language } = await write({ audioBase64: await fileAsBase64(recorder.uri), mediaType });
      if (!text) return setError("Couldn't hear that. Please try again.");
      handler.current(text, language);
    } catch (err) {
      setError(err);
    } finally {
      setWorking(false);
    }
  }, [recorder, write, hint, clip]);

  const start = useCallback(async () => {
    setError(null);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) return setError('Allow microphone access in Settings to use your voice.');
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, interruptionMode: 'doNotMix' });
      await recorder.prepareToRecordAsync();
      recorder.record();
      startedAt.current = Date.now();
      timer.current = setTimeout(stop, clip.maxMs);
      setListening(true);
    } catch {
      await microphoneOff();
      setError("The microphone couldn't be started. Please try again.");
    }
  }, [recorder, stop, clip]);

  // Leaving the screen while speaking: the recorder goes with it, so only the rest is put back.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (startedAt.current) {
        startedAt.current = 0;
        void microphoneOff();
      }
    },
    [],
  );

  return { supported: supported && !!AudioModule, listening, working, error, start, stop };
}
