import React from 'react';
import Svg, { Circle, Ellipse, Path, Text as SvgText } from 'react-native-svg';
import { useTheme } from '@/theme';

/**
 * The little leaf-headed fellow shown when something has gone wrong: eyes pointing two
 * different ways, a wobbly mouth, a bead of sweat and question marks all round. Lost, in short.
 */
export function LostCartoon({ size = 150, offline }: { size?: number; /** Lost for want of internet: a crossed-out signal in place of the sweat. */ offline?: boolean }) {
  const { c } = useTheme();
  return (
    <Svg width={size} height={(size * 140) / 160} viewBox="0 0 160 140" accessibilityLabel="A confused cartoon character">
      {/* The ground under him. */}
      <Ellipse cx={80} cy={130} rx={40} ry={6} fill={c.track} />

      {/* Feet, pointing different ways. */}
      <Ellipse cx={64} cy={124} rx={11} ry={6} fill={c.brand} transform="rotate(-14 64 124)" />
      <Ellipse cx={97} cy={124} rx={11} ry={6} fill={c.brand} transform="rotate(16 97 124)" />

      {/* The sprout on his head, drooping. */}
      <Path d="M80 38 C79 30 82 24 88 20" stroke={c.brand} strokeWidth={4} strokeLinecap="round" fill="none" />
      <Path d="M88 20 C96 10 110 12 112 22 C102 28 92 27 88 20 Z" fill={c.brand} />

      {/* Body. */}
      <Ellipse cx={80} cy={80} rx={44} ry={43} fill={c.brand} />
      <Ellipse cx={62} cy={58} rx={12} ry={7} fill="#FFFFFF" fillOpacity={0.18} transform="rotate(-28 62 58)" />

      {/* Worried eyebrows. */}
      <Path d="M52 56 L70 60" stroke={c.onBrand} strokeWidth={3.5} strokeLinecap="round" />
      <Path d="M108 55 L91 61" stroke={c.onBrand} strokeWidth={3.5} strokeLinecap="round" />

      {/* Eyes looking in two directions at once. */}
      <Circle cx={63} cy={76} r={12} fill="#FFFFFF" />
      <Circle cx={98} cy={76} r={12} fill="#FFFFFF" />
      <Circle cx={58} cy={72} r={5} fill="#14201B" />
      <Circle cx={103} cy={80} r={5} fill="#14201B" />

      {/* A mouth that cannot decide. */}
      <Path d="M66 102 q4.5 -6 9 0 t9 0 t9 0" stroke={c.onBrand} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />

      {offline ? (
        <>
          {/* A Wi-Fi signal with a line through it. */}
          <Path d="M118 34 A22 22 0 0 1 150 34" stroke={c.textFaint} strokeWidth={4} strokeLinecap="round" fill="none" />
          <Path d="M124 42 A14 14 0 0 1 144 42" stroke={c.textFaint} strokeWidth={4} strokeLinecap="round" fill="none" />
          <Circle cx={134} cy={51} r={3.5} fill={c.textFaint} />
          <Path d="M119 56 L149 24" stroke={c.danger} strokeWidth={4} strokeLinecap="round" />
        </>
      ) : (
        // A bead of sweat.
        <Path d="M128 50 C132 57 134 60 134 63 A6 6 0 0 1 122 63 C122 60 124 57 128 50 Z" fill={c.carbs} />
      )}

      <SvgText x={18} y={52} fontSize={30} fontWeight="700" fill={c.fat} transform="rotate(-18 18 52)">
        ?
      </SvgText>
      <SvgText x={136} y={104} fontSize={24} fontWeight="700" fill={c.protein} transform="rotate(16 136 104)">
        ?
      </SvgText>
      <SvgText x={30} y={98} fontSize={18} fontWeight="700" fill={c.textFaint} transform="rotate(10 30 98)">
        ?
      </SvgText>
    </Svg>
  );
}
