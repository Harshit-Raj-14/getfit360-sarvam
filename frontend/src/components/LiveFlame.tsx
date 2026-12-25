import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

// The fire, drawn on a 100 by 120 grid with its foot at the bottom: four flames one inside
// the other, from the red outside to the pale heart, and a wisp that has come away at the top.
const VIEW = '0 0 100 120';
const OUTER =
  'M50 116 C28 116 10 102 10 80 C10 68 16 60 20 52 C22 62 27 66 31 62 C29 46 36 34 44 28 C46 32 50 34 53 30 C56 20 52 10 48 2 C68 14 80 32 80 50 C83 46 86 44 88 40 C94 54 92 72 90 80 C90 102 72 116 50 116 Z';
const WISP = 'M22 44 C16 40 14 32 20 24 C22 30 26 34 26 40 C26 43 24 45 22 44 Z';
const MIDDLE =
  'M50 116 C34 116 22 104 22 86 C22 72 30 62 36 52 C38 60 42 60 44 54 C46 44 46 36 50 24 C60 36 70 50 70 66 C73 64 75 62 76 58 C80 70 78 82 78 88 C78 104 66 116 50 116 Z';
const INNER =
  'M50 116 C40 116 34 108 34 96 C34 86 40 80 44 72 C46 78 48 78 50 72 C51 66 52 62 54 56 C60 66 66 78 66 90 C68 88 69 86 70 84 C71 92 70 96 68 102 C65 111 58 116 50 116 Z';
const HEART = 'M50 116 C45 116 41 111 41 104 C41 98 45 95 47 90 C48 94 50 93 51 88 C55 94 59 100 59 106 C59 112 55 116 50 116 Z';

const RED = '#FF4D1F';
const ORANGE = '#FF9B45';
const YELLOW = '#FFD84D';
const PALE = '#FFF6C8';

/** Back and forth for ever between 0 and 1, at its own pace so the layers never move in step. */
function useFlicker(ms: number): Animated.Value {
  const [value] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(value, { toValue: 1, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(value, { toValue: 0, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [value, ms]);
  return value;
}

/** Round and round from 0 to 1: what the sparks rise on. */
function useRise(ms: number): Animated.Value {
  const [value] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(value, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [value, ms]);
  return value;
}

/** Where each spark leaves the fire, how far it drifts, and when in the cycle it sets off. */
const SPARKS = [
  { left: 0.3, drift: -8, from: 0 },
  { left: 0.66, drift: 7, from: 0.35 },
  { left: 0.48, drift: 3, from: 0.68 },
];

/**
 * A fire that is alight. Each of its four flames sways and stretches about its foot at a
 * speed of its own, the quicker the further in; the wisp at the top comes and goes; a glow
 * behind swells and fades; and sparks rise off it. All of it runs off the JS thread.
 */
export function LiveFlame({ size = 76 }: { size?: number }) {
  const outer = useFlicker(820);
  const middle = useFlicker(610);
  const inner = useFlicker(470);
  const heart = useFlicker(350);
  const glow = useFlicker(1100);
  const sparks = useRise(1900);

  const width = (size * 100) / 120;
  const flame = (drive: Animated.Value, stretch: number, sway: number) => ({
    transform: [
      { scaleY: drive.interpolate({ inputRange: [0, 1], outputRange: [1, stretch] }) },
      { scaleX: drive.interpolate({ inputRange: [0, 1], outputRange: [1, 2 - stretch] }) },
      { rotate: drive.interpolate({ inputRange: [0, 1], outputRange: [`${-sway}deg`, `${sway}deg`] }) },
    ],
  });
  const drawn = (d: string, fill: string) => (
    <Svg width={width} height={size} viewBox={VIEW}>
      <Path d={d} fill={fill} />
    </Svg>
  );

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'flex-end' }}>
      <Animated.View
        style={[
          styles.glow,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.1, 0.24] }),
            transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.12] }) }],
          },
        ]}
      />

      {SPARKS.map((spark, i) => {
        // Each spark's own trip through the cycle, set off at a different moment.
        const end = Math.min(1, spark.from + 0.32);
        return (
          <Animated.View
            key={i}
            style={[
              styles.spark,
              {
                left: size * spark.left,
                top: size * 0.22,
                opacity: sparks.interpolate({ inputRange: [spark.from, spark.from + 0.05, end - 0.04, end], outputRange: [0, 1, 0.7, 0], extrapolate: 'clamp' }),
                transform: [
                  { translateY: sparks.interpolate({ inputRange: [spark.from, end], outputRange: [0, -size * 0.3], extrapolate: 'clamp' }) },
                  { translateX: sparks.interpolate({ inputRange: [spark.from, end], outputRange: [0, spark.drift], extrapolate: 'clamp' }) },
                ],
              },
            ]}
          />
        );
      })}

      <Animated.View style={[styles.layer, flame(outer, 1.05, 2.5)]}>{drawn(OUTER, RED)}</Animated.View>
      {/* The wisp flares up and dies back, out of step with the fire it came from. */}
      <Animated.View
        style={[
          styles.layer,
          {
            opacity: middle.interpolate({ inputRange: [0, 1], outputRange: [1, 0.35] }),
            transform: [{ translateY: middle.interpolate({ inputRange: [0, 1], outputRange: [0, -size * 0.05] }) }],
          },
        ]}
      >
        {drawn(WISP, RED)}
      </Animated.View>
      <Animated.View style={[styles.layer, flame(middle, 1.08, -3.5)]}>{drawn(MIDDLE, ORANGE)}</Animated.View>
      <Animated.View style={[styles.layer, flame(inner, 1.12, 4.5)]}>{drawn(INNER, YELLOW)}</Animated.View>
      <Animated.View style={[styles.layer, flame(heart, 1.2, -5)]}>{drawn(HEART, PALE)}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  glow: { position: 'absolute', top: 0, backgroundColor: '#FF7A2B' },
  // Every flame stands on the same spot and moves about its foot.
  layer: { position: 'absolute', bottom: 0, transformOrigin: 'bottom' },
  spark: { position: 'absolute', width: 4, height: 4, borderRadius: 2, backgroundColor: '#FFC24A' },
});
