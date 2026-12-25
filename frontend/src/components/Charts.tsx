import React, { useId, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Line, LinearGradient as SvgLinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { fmt } from '@/lib/units';
import { fontFor, useTheme } from '@/theme';
import { T } from './T';

const HEIGHT = 170;
const PAD_TOP = 14;

function useWidth() {
  const [width, setWidth] = useState(0);
  return { width, onLayout: (e: { nativeEvent: { layout: { width: number } } }) => setWidth(e.nativeEvent.layout.width) };
}

/** Evenly spaced x-axis labels: first, middle, last. */
function AxisLabels({ labels, inset = 0 }: { labels: string[]; inset?: number }) {
  if (labels.length === 0) return null;
  const picks = labels.length <= 7 ? labels : [labels[0], labels[Math.floor(labels.length / 2)], labels[labels.length - 1]];
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6, marginLeft: inset }}>
      {picks.map((l, i) => (
        <T key={i} v="caption" color="textFaint">
          {l}
        </T>
      ))}
    </View>
  );
}

export function BarChart({
  values,
  labels,
  target,
  color,
}: {
  values: number[];
  labels: string[];
  target?: number | null;
  color: string;
}) {
  const { c } = useTheme();
  const { width, onLayout } = useWidth();
  // Round numbers up the side, as on the week chart, with the top one above the highest bar and the goal.
  const highest = Math.max(...values, 0);
  const step = niceStep(Math.max(highest, target ?? 0, 1) / 3);
  const max = step * Math.max(1, Math.ceil(Math.max(highest, (target ?? 0) * 1.05, 1) / step));
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const plot = Math.max(0, width - AXIS_WIDTH);
  const slot = values.length ? plot / values.length : 0;
  const barWidth = Math.max(2, Math.min(26, slot * 0.62));
  const top = PAD_TOP + LABEL_ROOM;
  const y = (v: number) => top + (HEIGHT - top) * (1 - v / max);
  const cx = (i: number) => AXIS_WIDTH + i * slot + slot / 2;

  // Only two bars carry their number, so the chart stays easy to read: the latest and the highest.
  const lastIndex = values.length - 1;
  const highIndex = values.indexOf(highest);
  const tagged = [lastIndex, highIndex].filter((i, n, all) => i >= 0 && values[i] > 0 && all.indexOf(i) === n);
  // Side by side, the two numbers would run into each other: the latest wins.
  if (tagged.length === 2 && Math.abs(cx(tagged[0]) - cx(tagged[1])) < 34) tagged.pop();

  return (
    <View onLayout={onLayout}>
      {width > 0 && (
        <Svg width={width} height={HEIGHT}>
          {ticks.map(t => (
            <React.Fragment key={t}>
              <Line x1={AXIS_WIDTH} x2={width} y1={y(t)} y2={y(t)} stroke={c.border} strokeWidth={t === 0 ? 1 : 0.7} />
              <SvgText fontFamily={SVG_FONT} x={AXIS_WIDTH - 6} y={y(t) + 3.5} fontSize={10} fill={c.textFaint} textAnchor="end">
                {short(t)}
              </SvgText>
            </React.Fragment>
          ))}
          {values.map((v, i) => {
            const h = Math.max(v > 0 ? 3 : 0, HEIGHT - y(v));
            const over = target != null && v > target * 1.05;
            return (
              <Rect
                key={i}
                x={AXIS_WIDTH + i * slot + (slot - barWidth) / 2}
                y={HEIGHT - h}
                width={barWidth}
                height={h}
                rx={Math.min(6, barWidth / 2)}
                fill={over ? c.danger : color}
                opacity={i === values.length - 1 ? 1 : 0.55}
              />
            );
          })}
          {target != null && target > 0 && (
            <>
              <Line x1={AXIS_WIDTH} x2={width} y1={y(target)} y2={y(target)} stroke={c.textFaint} strokeWidth={1} strokeDasharray="4 5" />
              <SvgText fontFamily={SVG_FONT} x={width - 2} y={y(target) - 4} fontSize={10} fill={c.textMuted} textAnchor="end">
                Goal
              </SvgText>
            </>
          )}
          {tagged.map(i => (
            <SvgText
              key={i}
              fontFamily={SVG_FONT}
              x={Math.min(width - 14, Math.max(AXIS_WIDTH + 14, cx(i)))}
              y={y(values[i]) - 6}
              fontSize={11}
              fontWeight="600"
              fill={c.text}
              textAnchor="middle"
            >
              {valueText(values[i])}
            </SvgText>
          ))}
        </Svg>
      )}
      <AxisLabels labels={labels} inset={AXIS_WIDTH} />
    </View>
  );
}

/** A value written on a chart: whole numbers, with one decimal place for small ones such as grams of fibre. */
function valueText(v: number) {
  return fmt(v, v < 10 ? 1 : 0);
}

export function LineChart({ values, labels, color }: { values: number[]; labels: string[]; color: string }) {
  const { c } = useTheme();
  const { width, onLayout } = useWidth();
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const inset = 8;
  // Room above the highest point and below the lowest for their numbers.
  const pad = PAD_TOP + 10;
  const x = (i: number) => (values.length === 1 ? width / 2 : inset + (i * (width - inset * 2)) / (values.length - 1));
  const y = (v: number) => pad + (HEIGHT - pad * 2) * (1 - (v - min) / span);
  const path = values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');

  // Only three points carry their number: the latest, the highest and the lowest. The lowest
  // has its number below it, the others above. Two numbers close together keep only the first.
  const lastIndex = values.length - 1;
  const tags: { i: number; below: boolean }[] = [];
  for (const tag of [
    { i: lastIndex, below: values.length > 1 && values[lastIndex] === min && min !== max },
    { i: values.indexOf(max), below: false },
    { i: values.indexOf(min), below: true },
  ]) {
    if (tag.i >= 0 && !tags.some(t => t.i === tag.i || (t.below === tag.below && Math.abs(x(t.i) - x(tag.i)) < 40))) tags.push(tag);
  }

  return (
    <View onLayout={onLayout}>
      {width > 0 && values.length > 0 && (
        <Svg width={width} height={HEIGHT}>
          <Line x1={0} x2={width} y1={HEIGHT - 1} y2={HEIGHT - 1} stroke={c.border} strokeWidth={1} />
          {values.length > 1 && <Path d={path} stroke={color} strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />}
          {values.map((v, i) => (
            <Circle
              key={i}
              cx={x(i)}
              cy={y(v)}
              r={i === values.length - 1 ? 5 : 3}
              fill={i === values.length - 1 ? color : c.surface}
              stroke={color}
              strokeWidth={2}
            />
          ))}
          {tags.map(({ i, below }) => (
            <SvgText
              key={i}
              fontFamily={SVG_FONT}
              x={Math.min(width - 16, Math.max(16, x(i)))}
              y={below ? y(values[i]) + 18 : y(values[i]) - 10}
              fontSize={11}
              fontWeight="600"
              fill={i === lastIndex ? c.text : c.textMuted}
              textAnchor="middle"
            >
              {fmt(values[i], 1)}
            </SvgText>
          ))}
        </Svg>
      )}
      <AxisLabels labels={labels} />
    </View>
  );
}

export interface WeekBar {
  key: string;
  label: string;
  /** Stacked bottom to top. One segment draws a plain bar. */
  segments: { value: number; color: string }[];
  /** Nothing was logged: no bar, and the line skips the day rather than dropping to zero. */
  missing?: boolean;
}

export type WeekChartKind = 'bar' | 'line';

const WEEK_HEIGHT = 150;
/** SVG text does not take the app's font by itself (on the web it falls back to a serif), so it is named. */
const SVG_FONT = Platform.OS === 'web' ? `${fontFor('400').fontFamily}, system-ui, sans-serif` : fontFor('400').fontFamily;
const AXIS_WIDTH = 34;
/** Room above the line chart's highest point for the chosen day's number. */
const LABEL_ROOM = 18;

/** 1, 2 or 5 times a power of ten: a step that makes round axis numbers. */
function niceStep(raw: number) {
  const power = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1))));
  const n = raw / power;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * power;
}

/** An axis number, short enough for the narrow strip beside the chart: 1500 is 1.5k. */
function short(v: number) {
  return v >= 10000 ? `${Math.round(v / 1000)}k` : v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : `${v}`;
}

/**
 * A week, one column per day, with round numbers up the side and a dashed goal line. As bars,
 * each day's parts stack; as a line, the days' totals join up over a soft fill, and the chosen
 * day carries its number. The chosen day is drawn in full, and tapping a column picks its day.
 */
export function WeekChart({
  bars,
  kind = 'bar',
  lineColor,
  target,
  selected,
  onPick,
}: {
  bars: WeekBar[];
  kind?: WeekChartKind;
  /** The line's colour; bars take theirs from their segments. */
  lineColor?: string;
  target?: number | null;
  selected?: string;
  onPick?: (key: string) => void;
}) {
  const { c } = useTheme();
  const { width, onLayout } = useWidth();
  // SVG ids are global on the web page, so each chart names its own.
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const totals = bars.map(b => (b.missing ? 0 : b.segments.reduce((s, x) => s + Math.max(0, x.value), 0)));
  const step = niceStep(Math.max(...totals, target ?? 0, 1) / 3);
  const max = step * Math.max(1, Math.ceil(Math.max(...totals, (target ?? 0) * 1.05, 1) / step));
  // With nothing to show there is no scale to read, only the baseline and a note.
  const empty = totals.every(t => t === 0) && !target;
  const ticks = empty ? [0] : Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const plot = Math.max(0, width - AXIS_WIDTH);
  const slot = bars.length ? plot / bars.length : 0;
  const barWidth = Math.max(4, Math.min(22, slot * 0.5));
  const top = kind === 'line' ? PAD_TOP + LABEL_ROOM : PAD_TOP;
  const y = (v: number) => top + (WEEK_HEIGHT - top) * (1 - v / max);
  const cx = (i: number) => AXIS_WIDTH + i * slot + slot / 2;

  // The line joins the days that have something; a day with nothing logged is left out.
  const points = bars.flatMap((b, i) => (b.missing ? [] : [{ i, key: b.key, x: cx(i), y: y(totals[i]), value: totals[i] }]));
  const color = lineColor ?? c.brand;
  const path = points.map((p, n) => `${n === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area =
    points.length > 1 ? `${path} L${points[points.length - 1].x.toFixed(1)},${WEEK_HEIGHT} L${points[0].x.toFixed(1)},${WEEK_HEIGHT} Z` : '';
  const chosen = points.find(p => p.key === selected);

  return (
    <View onLayout={onLayout}>
      {width > 0 && (
        <View>
          <Svg width={width} height={WEEK_HEIGHT}>
            <Defs>
              {kind === 'bar' &&
                bars.map((b, i) => {
                  const h = totals[i] > 0 ? Math.max(4, WEEK_HEIGHT - y(totals[i])) : 0;
                  return (
                    <ClipPath key={b.key} id={`${id}bar${i}`}>
                      <Rect x={AXIS_WIDTH + i * slot + (slot - barWidth) / 2} y={WEEK_HEIGHT - h} width={barWidth} height={h + 6} rx={barWidth / 2.6} />
                    </ClipPath>
                  );
                })}
              {kind === 'line' && (
                <SvgLinearGradient id={`${id}fill`} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={color} stopOpacity={0.28} />
                  <Stop offset="1" stopColor={color} stopOpacity={0} />
                </SvgLinearGradient>
              )}
            </Defs>
            {ticks.map(t => (
              <React.Fragment key={t}>
                <Line x1={AXIS_WIDTH} x2={width} y1={y(t)} y2={y(t)} stroke={c.border} strokeWidth={t === 0 ? 1 : 0.7} />
                <SvgText fontFamily={SVG_FONT} x={AXIS_WIDTH - 6} y={y(t) + 3.5} fontSize={10} fill={c.textFaint} textAnchor="end">
                  {empty ? '' : short(t)}
                </SvgText>
              </React.Fragment>
            ))}

            {kind === 'bar' &&
              bars.map((b, i) => {
                let base = 0;
                const dim = selected !== undefined && b.key !== selected;
                return (
                  <G key={b.key} clipPath={`url(#${id}bar${i})`} opacity={dim ? 0.62 : 1}>
                    {!b.missing &&
                      b.segments.map((s, j) => {
                        const from = base;
                        base += Math.max(0, s.value);
                        return (
                          <Rect
                            key={j}
                            x={AXIS_WIDTH + i * slot + (slot - barWidth) / 2}
                            y={y(base)}
                            width={barWidth}
                            height={Math.max(0, y(from) - y(base))}
                            fill={s.color}
                          />
                        );
                      })}
                  </G>
                );
              })}

            {kind === 'line' && !empty && (
              <>
                {area !== '' && <Path d={area} fill={`url(#${id}fill)`} />}
                {points.length > 1 && <Path d={path} stroke={color} strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />}
                {chosen && <Line x1={chosen.x} x2={chosen.x} y1={chosen.y} y2={WEEK_HEIGHT} stroke={color} strokeOpacity={0.35} strokeWidth={1} />}
                {points.map(p => {
                  const on = p.key === selected;
                  return <Circle key={p.key} cx={p.x} cy={p.y} r={on ? 5.5 : 3.5} fill={on ? color : c.surface} stroke={color} strokeWidth={2} />;
                })}
                {chosen && (
                  <SvgText fontFamily={SVG_FONT} x={chosen.x} y={chosen.y - 11} fontSize={11} fontWeight="600" fill={c.text} textAnchor="middle">
                    {Math.round(chosen.value).toLocaleString('en-US')}
                  </SvgText>
                )}
              </>
            )}

            {target != null && target > 0 && (
              <>
                <Line x1={AXIS_WIDTH} x2={width} y1={y(target)} y2={y(target)} stroke={c.text} strokeOpacity={0.45} strokeWidth={1} strokeDasharray="4 4" />
                <SvgText fontFamily={SVG_FONT} x={width - 2} y={y(target) - 4} fontSize={10} fill={c.textMuted} textAnchor="end">
                  Goal
                </SvgText>
              </>
            )}
          </Svg>
          {empty && (
            <View style={{ position: 'absolute', left: AXIS_WIDTH, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
              <T v="caption" color="textFaint">
                ⓘ No data yet
              </T>
            </View>
          )}
          {/* Tap targets laid over the chart: a whole column each, so they are easy to hit. */}
          {onPick && (
            <View style={{ position: 'absolute', left: AXIS_WIDTH, right: 0, top: 0, bottom: 0, flexDirection: 'row' }}>
              {bars.map(b => (
                <Pressable key={b.key} accessibilityRole="button" accessibilityLabel={`Show ${b.label}`} onPress={() => onPick(b.key)} style={{ flex: 1 }} />
              ))}
            </View>
          )}
        </View>
      )}
      <View style={{ flexDirection: 'row', marginLeft: AXIS_WIDTH, marginTop: 6 }}>
        {bars.map(b => (
          <T key={b.key} v="caption" center color={b.key === selected ? 'text' : 'textFaint'} style={{ flex: 1 }}>
            {b.label}
          </T>
        ))}
      </View>
    </View>
  );
}

/** Share-of-total ring. Segments are drawn clockwise from the top, with a small gap between them. */
export function Donut({ segments, size, stroke }: { segments: { value: number; color: string }[]; size: number; stroke: number }) {
  const { c } = useTheme();
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  const gap = 3;
  let offset = 0;

  return (
    <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.track} strokeWidth={stroke} fill="none" />
      {total > 0 &&
        segments.map((s, i) => {
          const length = (s.value / total) * circumference;
          const start = offset;
          offset += length;
          if (length <= gap) return null;
          return (
            <Circle
              key={i}
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={s.color}
              strokeWidth={stroke}
              fill="none"
              strokeDasharray={`${length - gap} ${circumference - length + gap}`}
              strokeDashoffset={-start}
            />
          );
        })}
    </Svg>
  );
}
