import AsyncStorage from '@react-native-async-storage/async-storage';

// Dietitian referral codes on this phone.
//
// A link to a code (getfit360://join/PRIYA-7K3Q, or the https one) can be opened before the
// person has signed in or answered the first-run questions. The code is kept here until they
// have, and then offered once (see usePendingReferral in app/_layout.tsx).

const PENDING_KEY = 'af.referral.pending.v1';

let pending: string | null = null;
let pendingRead = false;

/** Keeps a code from a link. Takes effect at once, so a screen about to be replaced can call it while drawing. */
export function setPendingReferral(code: string) {
  pending = code;
  pendingRead = true;
  AsyncStorage.setItem(PENDING_KEY, code).catch(() => {});
}

/** The code waiting from a link, if any; it stays until clearPendingReferral. */
export async function getPendingReferral(): Promise<string | null> {
  if (!pendingRead) {
    pendingRead = true;
    try {
      pending = (await AsyncStorage.getItem(PENDING_KEY)) ?? pending;
    } catch {
      // Cannot be read: as if there were none.
    }
  }
  return pending;
}

export function clearPendingReferral() {
  pending = null;
  pendingRead = true;
  AsyncStorage.removeItem(PENDING_KEY).catch(() => {});
}
