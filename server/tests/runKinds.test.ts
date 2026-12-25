import { describe, expect, it } from 'vitest';
import { RUN_ACTIVITY, runExtras, runKindOf, runPaceText } from '../src/lib/runKinds';

describe('tracked run kinds', () => {
  it('saves each kind as its activity and reads it back', () => {
    expect(RUN_ACTIVITY).toEqual({ run: 'running', walk: 'walking', ride: 'cycling' });
    expect(runKindOf('running')).toBe('run');
    expect(runKindOf('walking')).toBe('walk');
    expect(runKindOf('cycling')).toBe('ride');
    // Anything else was a run.
    expect(runKindOf('yoga')).toBe('run');
    expect(runKindOf(null)).toBe('run');
  });

  it('lists top speed and the highest point for runs and rides, not walks', () => {
    const measured = { steps: 6200, elevationGainM: 40, maxSpeedKmh: 38.44, maxElevationM: 921 };
    expect(runExtras({ kind: 'ride', ...measured })).toEqual(['40 m climbed', 'max 38.4 km/h', 'highest 921 m']);
    expect(runExtras({ kind: 'run', ...measured })).toEqual(['6,200 steps', '40 m climbed', 'max 38.4 km/h', 'highest 921 m']);
    expect(runExtras({ kind: 'walk', ...measured })).toEqual(['6,200 steps', '40 m climbed']);
    // Older runs have neither.
    expect(runExtras({ kind: 'run', steps: null, elevationGainM: null })).toEqual([]);
  });

  it('gives pace on foot and speed on a bike', () => {
    expect(runPaceText('run', 5000, 1500)).toBe('05:00 /km');
    expect(runPaceText('walk', 2000, 1200)).toBe('10:00 /km');
    expect(runPaceText('ride', 20000, 3600)).toBe('20.0 km/h');
    expect(runPaceText('ride', 10, 60)).toBeNull();
  });
});
