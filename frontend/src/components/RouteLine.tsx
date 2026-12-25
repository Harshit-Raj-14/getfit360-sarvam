import React, { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, Image, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import { distanceBetween, fitRoute, type RunPoint } from '@/lib/run';
import { fitRouteOnMap, loadMapImage, mapImagePath, type MapStyle } from '@/lib/runMap';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedG = Animated.createAnimatedComponent(G);

// The two ends of a route keep their own colours on every look, so they are never mistaken
// for each other or for a kilometre marker: a green "go" dot at the start, a flag at the finish.
export const START_COLOR = '#1FA971';
export const FINISH_COLOR = '#E5484D';
const POLE_COLOR = '#12202B';

interface Props {
  points: RunPoint[];
  /** The line's colour. With `colorEnd` it shades from this to that across the page. */
  color: string;
  colorEnd?: string;
  /** The colour of the page under the line, for the middle of the markers. */
  background: string;
  strokeWidth?: number;
  /** A soft halo under the line. */
  glow?: boolean;
  /** A numbered marker at each kilometre. */
  kmMarks?: boolean;
  /** Puts a street and terrain map under the line. `onMap` reports when it has loaded, or could not be. */
  map?: boolean;
  /** Which map: drawn streets, or the real ground photographed from above. */
  mapStyle?: MapStyle;
  onMap?: (loaded: boolean) => void;
  /**
   * For a route still being walked: the far end is where the user is now, drawn as an arrow
   * pointing the way they are going (degrees from north), or as a dot while that is not
   * known (null). The map under it, if any, then changes only when the route outgrows it.
   */
  arrow?: number | null;
  /** Draws the line from start to finish once, instead of showing it whole. */
  animate?: boolean;
  onDrawn?: () => void;
  style?: StyleProp<ViewStyle>;
}

/** Every kilometre on a short run, every 5 or 10 on a long one, so the markers do not crowd. */
const markEvery = (km: number) => (km <= 12 ? 1 : km <= 45 ? 5 : 10);

/** The route of a run as a line on an empty page or a map, scaled to fill the space it is given. */
export function RouteLine({ points, color, colorEnd, background, strokeWidth = 5, glow, kmMarks, map, mapStyle = 'outdoors', onMap, arrow, animate, onDrawn, style }: Props) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const progress = useState(() => new Animated.Value(animate ? 0 : 1))[0];
  // The markers come in once the line has reached them.
  const extras = useState(() => new Animated.Value(animate ? 0 : 1))[0];
  const live = arrow !== undefined;

  const route = useMemo(() => {
    if (!size) return null;
    const padding = strokeWidth * 3.5;
    // On a map the line has to be placed the way the map is drawn, to sit on its streets.
    const onMapFit = map ? fitRouteOnMap(points, size.w, size.h, padding, live) : null;
    const { lines } = onMapFit ?? fitRoute(points, size.w, size.h, padding);
    const flat = lines.flat();
    const marks: { x: number; y: number; km: number }[] = [];
    if (kmMarks) {
      let metres = 0;
      for (let i = 1; i < points.length; i++) {
        if (points[i].seg !== points[i - 1].seg) continue;
        const step = distanceBetween(points[i - 1], points[i]);
        const next = (Math.floor(metres / 1000) + 1) * 1000;
        // Where along this step the kilometre was passed. A step is far shorter than a kilometre.
        if (step > 0 && metres + step >= next) {
          const f = (next - metres) / step;
          marks.push({
            x: flat[i - 1].x + (flat[i].x - flat[i - 1].x) * f,
            y: flat[i - 1].y + (flat[i].y - flat[i - 1].y) * f,
            km: next / 1000,
          });
        }
        metres += step;
      }
    }
    const every = markEvery(marks.length);
    return {
      lines: lines.map(line => ({
        d: line.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' '),
        length: line.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y) : 0), 0),
      })),
      marks: marks.filter(m => m.km % every === 0),
      // A walk in progress asks for a plainer picture: it is fetched again and again, over mobile data.
      mapPath: onMapFit?.center ? mapImagePath(onMapFit.center, onMapFit.zoom, size.w, size.h, live ? 1 : 1.5, mapStyle) : null,
      first: flat[0],
      last: flat[flat.length - 1],
      moved: flat.length > 1,
    };
  }, [points, size, strokeWidth, kmMarks, map, mapStyle, live]);

  // The map comes from our server, which fetches it from the map provider.
  const mapPath = route?.mapPath ?? null;
  const [mapImage, setMapImage] = useState<{ path: string; uri: string } | null>(null);
  useEffect(() => {
    if (!mapPath) return;
    let wanted = true;
    loadMapImage(mapPath).then(
      uri => wanted && setMapImage({ path: mapPath, uri }),
      () => wanted && onMap?.(false),
    );
    return () => {
      wanted = false;
    };
    // Asked for once per map; `onMap` is only told the outcome.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapPath]);

  const ready = route !== null;
  useEffect(() => {
    if (!animate || !ready) return;
    const drawing = Animated.sequence([
      Animated.timing(progress, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }),
      Animated.timing(extras, { toValue: 1, duration: 350, useNativeDriver: false }),
    ]);
    drawing.start(({ finished }) => finished && onDrawn?.());
    return () => drawing.stop();
    // The line is drawn once, when the page has been measured.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animate, ready]);

  const stroke = colorEnd ? 'url(#route)' : color;
  const r = strokeWidth;
  // The markers are sized from the line, but never so small that the two ends look alike.
  const m = Math.max(r, 3.2);

  return (
    <View style={style} onLayout={e => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {mapImage && mapImage.path === mapPath && (
        <Image
          source={{ uri: mapImage.uri }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          onLoad={() => onMap?.(true)}
          onError={() => onMap?.(false)}
          accessibilityIgnoresInvertColors
        />
      )}
      {size && route && (
        // Placed over the map, not after it: a browser would otherwise paint the map on top.
        <Svg width={size.w} height={size.h} style={StyleSheet.absoluteFill}>
          {colorEnd && route.first && route.last && (
            <Defs>
              {/* Across the page, in page units: a straight route and a loop both get their shading. */}
              <LinearGradient id="route" gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={size.w} y2={size.h}>
                <Stop offset="0" stopColor={color} />
                <Stop offset="1" stopColor={colorEnd} />
              </LinearGradient>
            </Defs>
          )}
          {route.lines.map((line, i) => {
            if (line.length === 0) return null;
            // A dash as long as the line, slid back along it, shows the line growing.
            const dash = animate
              ? {
                  strokeDasharray: [line.length, line.length],
                  strokeDashoffset: progress.interpolate({ inputRange: [0, 1], outputRange: [line.length, 0] }),
                }
              : {};
            const shape = { d: line.d, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none', ...dash } as const;
            return (
              <React.Fragment key={i}>
                {/* On a map the halo is a pale edge instead, so the line stands out from the streets. */}
                {(glow || map) && (
                  <AnimatedPath
                    {...shape}
                    stroke={map ? '#FFFFFF' : color}
                    strokeWidth={strokeWidth * (map ? 1.9 : 3.2)}
                    opacity={map ? 0.95 : 0.14}
                  />
                )}
                <AnimatedPath {...shape} stroke={stroke} strokeWidth={strokeWidth} />
              </React.Fragment>
            );
          })}

          {/* The start: a green dot with a "go" triangle. Not drawn before the user has moved off it. */}
          {route.first && route.moved && (
            <G>
              <Circle cx={route.first.x} cy={route.first.y} r={m * 1.5} fill={START_COLOR} stroke="#FFFFFF" strokeWidth={m * 0.45} />
              <Path
                d={`M${route.first.x - m * 0.45} ${route.first.y - m * 0.7} L${route.first.x + m * 0.8} ${route.first.y} L${route.first.x - m * 0.45} ${route.first.y + m * 0.7} Z`}
                fill="#FFFFFF"
              />
            </G>
          )}

          <AnimatedG opacity={extras}>
            {route.marks.map(mark => (
              <G key={mark.km}>
                <Circle cx={mark.x} cy={mark.y} r={r * 1.7} fill={background} stroke={color} strokeWidth={1.5} />
                <SvgText x={mark.x} y={mark.y + r * 0.62} fontSize={r * 1.75} fontWeight="700" fill={color} textAnchor="middle">
                  {mark.km}
                </SvgText>
              </G>
            ))}

            {route.last &&
              (live ? (
                // Where the user is now. The arrow turns with them; standing still it is a dot.
                <G>
                  <Circle cx={route.last.x} cy={route.last.y} r={18} fill={color} opacity={0.16} />
                  {arrow == null ? (
                    <Circle cx={route.last.x} cy={route.last.y} r={7} fill={color} stroke="#FFFFFF" strokeWidth={2.5} />
                  ) : (
                    <G transform={`translate(${route.last.x} ${route.last.y}) rotate(${arrow})`}>
                      <Path d="M0 -12 L9 10 L0 5 L-9 10 Z" fill={color} stroke="#FFFFFF" strokeWidth={2.5} strokeLinejoin="round" />
                    </G>
                  )}
                </G>
              ) : (
                // The finish: a flag on a pole, planted on the last point.
                route.moved && (
                  <G>
                    {glow && <Circle cx={route.last.x} cy={route.last.y} r={m * 2.4} fill={FINISH_COLOR} opacity={0.2} />}
                    <Path d={`M${route.last.x} ${route.last.y} V${route.last.y - m * 4.4}`} stroke="#FFFFFF" strokeWidth={m * 0.95} strokeLinecap="round" />
                    <Path d={`M${route.last.x} ${route.last.y} V${route.last.y - m * 4.4}`} stroke={POLE_COLOR} strokeWidth={m * 0.5} strokeLinecap="round" />
                    <Path
                      d={`M${route.last.x} ${route.last.y - m * 4.4} L${route.last.x + m * 3} ${route.last.y - m * 3.3} L${route.last.x} ${route.last.y - m * 2.2} Z`}
                      fill={FINISH_COLOR}
                      stroke="#FFFFFF"
                      strokeWidth={m * 0.3}
                      strokeLinejoin="round"
                    />
                    <Circle cx={route.last.x} cy={route.last.y} r={m * 0.75} fill={POLE_COLOR} stroke="#FFFFFF" strokeWidth={m * 0.3} />
                  </G>
                )
              ))}
          </AnimatedG>
        </Svg>
      )}
    </View>
  );
}
