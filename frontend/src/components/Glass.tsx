import React, { useEffect, useRef, useState } from 'react';
import Svg, { ClipPath, Defs, G, Path, Rect } from 'react-native-svg';

// The tumbler is the "glass-water" icon from Lucide (lucide.dev, ISC licence), drawn on its
// 24-unit grid. Everything below is in those units; the Svg scales it to the size asked for.
const TUMBLER = 'M5.116 4.104A1 1 0 0 1 6.11 3h11.78a1 1 0 0 1 .994 1.105L17.19 20.21A2 2 0 0 1 15.2 22H8.8a2 2 0 0 1-2-1.79z';
/** The part of the grid the tumbler takes up, with room above it for the ice to fall in. */
const VIEW = { x: 3.5, y: 0, w: 17, h: 23.5 };
const MID_X = 12;
/** Where the left wall is at a given height: the tumbler narrows towards its base. */
const wallX = (y: number) => 5 + (y - 3) * 0.0947;

/** The water's surface when the glass is full, leaving room for the ice, and when it is empty. */
const FULL_Y = 7.4;
const FLOOR_Y = 21.4;
const WAVE_STEPS = 28;

/** How long the water keeps moving after its level changes. */
const SETTLE_MS = 3200;
/** An ice cube's fall into the glass, in seconds. */
const FALL_S = 0.45;

/** The ice: where across the surface each cube floats, its size, and the angle it rests at. */
const CUBES = [
  { at: 0.12, size: 3.1, angle: -14 },
  { at: 0.5, size: 2.7, angle: 9 },
  { at: 0.88, size: 2.9, angle: -5 },
];
const ICE = '#EAF6FF';

/** What is drawn in one frame. */
interface Scene {
  /** 0..1, how full the glass is. */
  level: number;
  /** Seconds on the glass's own clock: the waves run on it. */
  time: number;
  /** 1 just after the level changed, fading to 0 as the water comes to rest. */
  slosh: number;
  /** When each cube was last dropped, on the same clock. */
  drops: number[];
}

const surfaceTop = (level: number) => FLOOR_Y - (FLOOR_Y - FULL_Y) * level;

/** The height of the water's surface at `x`: ripples running along it, and the whole of it rocking while it settles. */
function surfaceY(scene: Scene, x: number, shift = 0): number {
  // Calm when nearly empty or full, so the surface stays inside the glass.
  const room = Math.min(1, scene.level * 8, (1 - scene.level) * 8);
  const ripple = (0.22 + 0.85 * scene.slosh) * Math.sin(x * 0.75 + scene.time * 5.5 + shift);
  const rock = 0.95 * scene.slosh * Math.sin(scene.time * 9) * ((x - MID_X) / 7);
  return surfaceTop(scene.level) + room * (ripple + rock);
}

/** The water as a block wider than the glass; the tumbler's own shape cuts it to fit. */
function waterPath(scene: Scene, shift: number): string {
  const left = VIEW.x;
  const right = VIEW.x + VIEW.w;
  let d = `M${left} ${VIEW.y + VIEW.h}`;
  for (let i = 0; i <= WAVE_STEPS; i++) {
    const x = left + ((right - left) * i) / WAVE_STEPS;
    d += ` L${x.toFixed(2)} ${surfaceY(scene, x, shift).toFixed(2)}`;
  }
  return `${d} L${right} ${VIEW.y + VIEW.h} Z`;
}

/** Where a cube is: falling in from above the glass, plunging, then bobbing on the surface. */
function cube(scene: Scene, i: number): { x: number; y: number; angle: number } | null {
  const since = scene.time - scene.drops[i];
  if (since < 0) return null;
  const { at, size, angle } = CUBES[i];
  const left = wallX(surfaceTop(scene.level)) + 0.9;
  const x = left + (24 - 2 * left - size) * at;
  // Floats a little under half out of the water, and sits on the bottom of an empty glass.
  const rest = Math.min(surfaceY(scene, x + size / 2) - size * 0.45, FLOOR_Y - size);
  if (since < FALL_S) {
    const fallen = (since / FALL_S) ** 2;
    const from = VIEW.y - size;
    return { x, y: from + (rest - from) * fallen, angle: angle + 70 * (1 - fallen) };
  }
  const afloat = since - FALL_S;
  const bob = 1.3 * Math.exp(-3.5 * afloat) * Math.sin(10 * afloat);
  return { x, y: Math.min(rest + bob, FLOOR_Y - size), angle: angle + 7 * scene.slosh * Math.sin(scene.time * 8 + i) };
}

/**
 * A glass of water with ice, filled to `level` (0..1). The level springs to each new value
 * and the water rocks and ripples until it settles. The ice falls in when the glass first
 * shows, and one more cube drops in every time the level changes.
 */
export function Glass({ level, color, height = 124 }: { level: number; color: string; height?: number }) {
  const target = Math.max(0, Math.min(1, level));
  const [scene, setScene] = useState<Scene>({ level: 0, time: 0, slosh: 0, drops: CUBES.map(() => Infinity) });
  const state = useRef({ origin: 0, level: 0, drops: CUBES.map(() => Infinity), next: 0 });

  useEffect(() => {
    const s = state.current;
    const started = Date.now();
    if (!s.origin) {
      s.origin = started;
      // All the ice at first, one cube after another.
      s.drops = CUBES.map((_, i) => 0.25 + i * 0.16);
    } else {
      s.drops[s.next] = (started - s.origin) / 1000;
      s.next = (s.next + 1) % CUBES.length;
    }
    const from = s.level;

    let frame: number;
    const step = () => {
      const now = Date.now();
      const t = (now - started) / 1000;
      // A spring: a little past the new level, then back to it.
      s.level = Math.max(0, Math.min(1, from + (target - from) * (1 - Math.exp(-7 * t) * Math.cos(8 * t))));
      const moving = now - started < SETTLE_MS;
      setScene({
        level: moving ? s.level : target,
        time: (now - s.origin) / 1000,
        slosh: moving ? Math.exp(-1.8 * t) * (1 - t / (SETTLE_MS / 1000)) : 0,
        drops: [...s.drops],
      });
      if (moving) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  const wet = scene.level > 0.005;

  return (
    <Svg width={(height * VIEW.w) / VIEW.h} height={height} viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`}>
      <Defs>
        <ClipPath id="tumbler">
          <Path d={TUMBLER} />
        </ClipPath>
      </Defs>
      {/* The glass itself, faintly tinted so it reads as glass even when empty. */}
      <Path d={TUMBLER} fill={color} fillOpacity={0.07} />
      {/* A second, paler wave behind the first gives the surface some depth. */}
      {wet && (
        <G clipPath="url(#tumbler)">
          <Path d={waterPath(scene, Math.PI)} fill={color} fillOpacity={0.3} />
        </G>
      )}
      {CUBES.map((spec, i) => {
        const at = cube(scene, i);
        if (!at) return null;
        const mid = spec.size / 2;
        return (
          <Rect
            key={i}
            x={at.x}
            y={at.y}
            width={spec.size}
            height={spec.size}
            rx={0.7}
            fill={ICE}
            fillOpacity={0.92}
            stroke={color}
            strokeOpacity={0.5}
            strokeWidth={0.22}
            transform={`rotate(${at.angle.toFixed(1)} ${(at.x + mid).toFixed(2)} ${(at.y + mid).toFixed(2)})`}
          />
        );
      })}
      {/* In front of the ice, so the part of a cube under the surface shows through the water. */}
      {wet && (
        <G clipPath="url(#tumbler)">
          <Path d={waterPath(scene, 0)} fill={color} fillOpacity={0.72} />
        </G>
      )}
      {/* Light catching the left side of the glass. */}
      <Path d="M7.2 6.2 L8.05 15.2" stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={0.7} strokeLinecap="round" />
      <Path d={TUMBLER} stroke={color} strokeOpacity={0.6} strokeWidth={0.8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}
