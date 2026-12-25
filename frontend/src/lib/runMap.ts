import { request } from '@/api/client';
import type { RunPoint } from '@/api/types';

// A street map under the route on the picture of a run. The map is one still image from
// Mapbox; the route is drawn over it by the app, placed with the same projection the map
// uses so the line sits on the right streets.
//
// The app never talks to Mapbox itself. It asks our server for the picture, and the server,
// which holds the Mapbox token, fetches it. So there is no map key inside the app, and
// whether maps are offered at all is the server's to say (useMapStatus in hooks/queries.ts).

/** A drawn map of streets and paths, or photographs of the real ground from above. */
export type MapStyle = 'outdoors' | 'satellite';

/** Mapbox's whole world is this many pixels wide at zoom 0, and doubles with each zoom. */
const WORLD = 512;
/** Closer than this a short run would fill the picture with one street corner. */
const MAX_ZOOM = 17;
/** The largest still image Mapbox makes, each way, before its own doubling for sharp screens. */
const MAX_IMAGE = 1280;

// Web Mercator, as every street map on the web uses: where a place is on the zoom-0 world.
const worldX = (lng: number) => (WORLD * (lng + 180)) / 360;
function worldY(lat: number) {
  const s = Math.sin((lat * Math.PI) / 180);
  return WORLD * (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI));
}
const lngAt = (x: number) => (x / WORLD) * 360 - 180;
const latAt = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / WORLD))) * 180) / Math.PI;

/**
 * The route fitted into a box of `width` × `height` the way a map shows it, and which map
 * that is: its centre and zoom. Same shape of answer as `fitRoute` in lib/run.ts.
 */
export function fitRouteOnMap(points: RunPoint[], width: number, height: number, padding: number, steady = false) {
  if (!points.length) return { lines: [] as { x: number; y: number }[][], center: null, zoom: 0 };
  const xs = points.map(p => worldX(p.lng));
  const ys = points.map(p => worldY(p.lat));
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = Math.max(...ys) - minY;
  const fit = Math.min(spanX ? (width - padding * 2) / spanX : Infinity, spanY ? (height - padding * 2) / spanY : Infinity);
  let scale = Math.min(fit, 2 ** MAX_ZOOM);
  let midX = minX + spanX / 2;
  let midY = minY + spanY / 2;
  if (steady) {
    // A route still being walked grows with every reading, and each new fit would be a new
    // map picture. So the zoom moves in whole steps and the centre in quarter-screen steps:
    // the same picture then serves until the route has clearly outgrown it.
    scale = 2 ** Math.floor(Math.log2(scale));
    const stepX = width / 4 / scale;
    const stepY = height / 4 / scale;
    midX = Math.round(midX / stepX) * stepX;
    midY = Math.round(midY / stepY) * stepY;
  }

  const lines: { x: number; y: number }[][] = [];
  points.forEach((p, i) => {
    const at = { x: width / 2 + (xs[i] - midX) * scale, y: height / 2 + (ys[i] - midY) * scale };
    if (i === 0 || points[i - 1].seg !== p.seg) lines.push([at]);
    else lines[lines.length - 1].push(at);
  });
  return { lines, center: { lat: latAt(midY), lng: lngAt(midX) }, zoom: Math.log2(scale) };
}

/**
 * Where on our server the map image for a box of `width` × `height` showing that centre and
 * zoom is asked for. `sharpness` asks for more pixels than the box has on screen, since the
 * picture is shared larger than it is shown.
 */
export function mapImagePath(center: { lat: number; lng: number }, zoom: number, width: number, height: number, sharpness = 1.5, style: MapStyle = 'outdoors'): string {
  const k = Math.min(sharpness, MAX_IMAGE / width, MAX_IMAGE / height);
  // More pixels for the same ground is a deeper zoom.
  const z = Math.max(0, zoom + Math.log2(k));
  return `/runs/map?lat=${center.lat.toFixed(5)}&lng=${center.lng.toFixed(5)}&zoom=${z.toFixed(2)}&width=${Math.round(width * k)}&height=${Math.round(height * k)}&style=${style}`;
}

// A map already fetched is kept while the app is open: switching between looks and shapes
// asks for the same few pictures again and again.
const KEPT = 12;
const loaded = new Map<string, Promise<string>>();

/** The map image for that address, as something an Image can show. Fails when it cannot be had. */
export function loadMapImage(path: string): Promise<string> {
  let image = loaded.get(path);
  if (!image) {
    image = request<{ image: string }>('GET', path, undefined, { noQueue: true }).then(r => r.image);
    loaded.set(path, image);
    // One that failed is asked for afresh next time.
    image.catch(() => loaded.delete(path));
    if (loaded.size > KEPT) loaded.delete(loaded.keys().next().value!);
  }
  return image;
}
