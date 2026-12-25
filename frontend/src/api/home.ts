import type { Home } from './types';

// The app asks for everything it opens with in one request (GET /home). While that request
// is on its way, the screens that are already up must not each ask for their own part of it
// as well: they wait for it here and take their part from its answer.

interface Flight {
  answer: Promise<Home | null>;
  landed: boolean;
  /** Something was changed on the server after it left, so its answer may already be out of date. */
  overtaken: boolean;
}

let flight: Flight | null = null;

/** Notes a request for the opening answer that has just been sent. */
export function trackHome(request: Promise<Home>): void {
  const mine: Flight = {
    // A failed request is no answer: whoever waited then asks for their own part.
    answer: request.then(
      home => home,
      () => null,
    ),
    landed: false,
    overtaken: false,
  };
  flight = mine;
  mine.answer.then(() => {
    mine.landed = true;
  });
}

/**
 * The opening answer, when one is on its way and can still be trusted; null otherwise.
 * Once it has arrived it is not handed out again: its parts are in the cache by then, and
 * a screen that asks later wants what the server has now.
 */
export function homeOnItsWay(): Promise<Home | null> | null {
  return flight && !flight.landed && !flight.overtaken ? flight.answer : null;
}

/** True when the answer just received was not overtaken by a change, and so may be kept. */
export function homeStillGood(): boolean {
  return flight !== null && !flight.overtaken;
}

// Signing in and registering this phone for notifications change nothing the opening answer holds.
const CHANGES_NOTHING_SHOWN = ['/auth/', '/settings/push-token'];

/** Called for every request that changes something on the server. */
export function noteChange(path: string): void {
  if (flight && !CHANGES_NOTHING_SHOWN.some(prefix => path.startsWith(prefix))) flight.overtaken = true;
}
