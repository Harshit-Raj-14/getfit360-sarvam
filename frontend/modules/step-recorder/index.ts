import { requireOptionalNativeModule } from 'expo';

// Android only: the steps Google Play services records from the phone's own step sensor.
// See android/src/main/java/com/getfit360/steprecorder/StepRecorderModule.kt.

interface StepRecorder {
  /** False on a phone without Google Play services, or with one too old to record. */
  isAvailable(): boolean;
  /** Starts the recording, or renews it. The physical-activity permission must be held first. */
  subscribe(): Promise<void>;
  /** Stops the recording; what was recorded can no longer be read. */
  unsubscribe(): Promise<void>;
  /** Steps recorded between two moments, in milliseconds since 1970. */
  stepsBetween(fromMs: number, toMs: number): Promise<number>;
}

/** Null on iPhone, in a browser, and in a build made before this was added (or Expo Go). */
export const stepRecorder = requireOptionalNativeModule<StepRecorder>('StepRecorder');
