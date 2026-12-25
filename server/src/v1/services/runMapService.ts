import { env } from '../../lib/env';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { properties } from '../../lib/properties';

// The street map under the route on the picture of a run: one still image from Mapbox.
// The app asks this server for it and the server asks Mapbox, so the Mapbox token stays
// here and is never inside the app. Without a token, or with MAP_MAPBOX_ENABLED switched
// off (lib/properties.ts), there is no map picture, and the app does not offer one.

/** Whether Mapbox map pictures can be had. */
export const mapAvailable = async () => env.MAPBOX_TOKEN !== undefined && (await properties()).MAP_MAPBOX_ENABLED;

/**
 * Whether the app may show its live Google map. The key for it is built into the app, so
 * this is only the switch; an app built without a key does not show it either way.
 */
export const googleMapAvailable = async () => (await properties()).MAP_GOOGLE_ENABLED;

export interface MapRequest {
  lat: number;
  lng: number;
  zoom: number;
  width: number;
  height: number;
  style?: MapStyle;
}

export type MapStyle = 'outdoors' | 'satellite';

const STYLES: Record<MapStyle, string> = {
  /** Streets, parks and paths: the style made for being outdoors on foot. */
  outdoors: 'mapbox/outdoors-v12',
  /** The real ground, photographed from above, with street names over it. */
  satellite: 'mapbox/satellite-streets-v12',
};
const TIMEOUT_MS = 10_000;

// The same picture is asked for again whenever a user reopens a run, so the last few are
// kept. In memory, per server instance; a restart only costs a few repeat requests.
const KEPT = 40;
const kept = new Map<string, string>();

/** The map as a data: address the app can show as it is. */
export async function runMapImage(q: MapRequest): Promise<string> {
  if (!env.MAPBOX_TOKEN || !(await mapAvailable())) throw new AppError(404, 'NOT_FOUND', 'Maps are not set up on this server');
  const at = `${q.lng.toFixed(5)},${q.lat.toFixed(5)},${q.zoom.toFixed(2)},0/${q.width}x${q.height}@2x`;

  const style = STYLES[q.style ?? 'outdoors'];
  const key = `${style}/${at}`;
  const hit = kept.get(key);
  if (hit) {
    // Moved to the back of the queue: the least recently used is dropped first.
    kept.delete(key);
    kept.set(key, hit);
    return hit;
  }

  let res: Response;
  try {
    res = await fetch(
      `https://api.mapbox.com/styles/v1/${style}/static/${at}?access_token=${encodeURIComponent(env.MAPBOX_TOKEN)}`,
      { signal: AbortSignal.timeout(TIMEOUT_MS) },
    );
  } catch {
    throw new AppError(502, 'MAP_UNAVAILABLE', 'The map could not be loaded. Try again later');
  }
  if (!res.ok) {
    // A refused token or a used-up allowance is ours to fix, not the user's.
    logger.warn({ status: res.status }, 'Mapbox refused a map image');
    throw new AppError(502, 'MAP_UNAVAILABLE', 'The map could not be loaded. Try again later');
  }
  const image = `data:${res.headers.get('content-type') ?? 'image/png'};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;

  kept.set(key, image);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return image;
}
