import React from 'react';
import { type StyleProp, View, type ViewStyle } from 'react-native';
import { radius, space, useTheme } from '@/theme';

// What a page looks like while it loads: its shape in plain blocks, so nothing jumps when the
// content lands. Loading (ui.tsx) draws one of these and makes it pulse.

/** A placeholder block in the shape of what is coming: a line of text, a number, a ring. */
export function Skeleton({ width, height = 14, round, style }: { width?: ViewStyle['width']; height?: number; round?: boolean; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return <View style={[{ width, height, backgroundColor: c.track, borderRadius: round ? height / 2 : 6 }, style]} />;
}

/** A card's surface, as Card draws it. */
function Surface({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return <View style={[{ backgroundColor: c.surface, borderRadius: radius.lg, padding: space.lg + 2, gap: space.md }, style]}>{children}</View>;
}

/** Two lines of text, a heavier one over a lighter one. */
function Lines({ first = '60%', second = '38%' }: { first?: ViewStyle['width']; second?: ViewStyle['width'] }) {
  return (
    <View style={{ flex: 1, gap: 7 }}>
      <Skeleton width={first} height={15} />
      <Skeleton width={second} height={11} />
    </View>
  );
}

/** A row of a list: a round picture and two lines. */
function ListRow({ i }: { i: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Skeleton width={40} height={40} round />
      {/* The lines are not all one length, as real names and details are not. */}
      <Lines first={WIDTHS[i % WIDTHS.length]} second={(['38%', '30%', '44%'] as const)[i % 3]} />
    </View>
  );
}

const WIDTHS: ViewStyle['width'][] = ['62%', '48%', '72%', '55%', '40%'];
/** Bar heights for a week's chart, as shares of its height. */
const BARS = [0.55, 0.8, 0.4, 0.95, 0.65, 0.3, 0.72];

function ListShape({ rows = 5 }: { rows?: number }) {
  return (
    <Surface style={{ gap: 18 }}>
      {Array.from({ length: rows }, (_, i) => (
        <ListRow key={i} i={i} />
      ))}
    </Surface>
  );
}

function CardsShape() {
  return (
    <>
      {[0, 1, 2].map(i => (
        <Surface key={i}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Skeleton width={36} height={36} round />
            <Lines first={WIDTHS[i]} />
          </View>
          <Skeleton width="100%" height={10} />
          <Skeleton width={WIDTHS[i + 1]} height={10} />
        </Surface>
      ))}
    </>
  );
}

function DetailShape() {
  return (
    <>
      <Skeleton width="100%" height={180} style={{ borderRadius: radius.lg }} />
      <View style={{ gap: 8 }}>
        <Skeleton width="58%" height={22} />
        <Skeleton width="85%" height={12} />
        <Skeleton width="70%" height={12} />
      </View>
      <ListShape rows={3} />
    </>
  );
}

function FormShape() {
  return (
    <>
      {[0, 1, 2, 3].map(i => (
        <View key={i} style={{ gap: 8 }}>
          <Skeleton width={[90, 120, 70, 104][i]} height={12} />
          <Skeleton width="100%" height={52} style={{ borderRadius: radius.md }} />
        </View>
      ))}
    </>
  );
}

/** A chart inside a card that is already drawn: a figure over a week of bars. */
function ChartShape() {
  return (
    <View style={{ gap: 14 }}>
      <View style={{ gap: 7 }}>
        <Skeleton width={110} height={24} />
        <Skeleton width={150} height={11} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, height: 130 }}>
        {BARS.map((share, i) => (
          <Skeleton key={i} height={130 * share} style={{ flex: 1, borderRadius: 6 }} />
        ))}
      </View>
    </View>
  );
}

/** A month: seven days across, five weeks down. */
function CalendarShape() {
  return (
    <View style={{ gap: 10 }}>
      {[0, 1, 2, 3, 4].map(week => (
        <View key={week} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          {[0, 1, 2, 3, 4, 5, 6].map(day => (
            <Skeleton key={day} width={34} height={34} round />
          ))}
        </View>
      ))}
    </View>
  );
}

function ChatShape() {
  return (
    <View style={{ gap: 12, padding: space.lg }}>
      {[0, 1, 2, 3, 4].map(i => (
        <Skeleton
          key={i}
          width={WIDTHS[i]}
          height={i === 2 ? 64 : 42}
          style={{ borderRadius: 18, alignSelf: i % 2 ? 'flex-end' : 'flex-start' }}
        />
      ))}
    </View>
  );
}

/** A post in the feed: who shared it, the picture, a line under it. */
function FeedShape() {
  return (
    <>
      {[0, 1].map(i => (
        <View key={i} style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Skeleton width={36} height={36} round />
            <Lines first={WIDTHS[i]} second="25%" />
          </View>
          <Skeleton width="100%" height={260} style={{ borderRadius: radius.md }} />
          <Skeleton width="65%" height={12} />
        </View>
      ))}
    </>
  );
}

/** A few short lines, for a small part of a page or a panel. */
function RowsShape() {
  return (
    <>
      {[0, 1, 2].map(i => (
        <ListRow key={i} i={i} />
      ))}
    </>
  );
}

/** A page of reading: a heading and paragraphs. */
function TextShape() {
  return (
    <>
      <Skeleton width="75%" height={24} />
      {[0, 1, 2].map(p => (
        <View key={p} style={{ gap: 8 }}>
          <Skeleton width="100%" height={12} />
          <Skeleton width="96%" height={12} />
          <Skeleton width="88%" height={12} />
          <Skeleton width={WIDTHS[p]} height={12} />
        </View>
      ))}
    </>
  );
}

/** Where buttons will be. */
function ButtonsShape() {
  return (
    <>
      <Skeleton width="100%" height={54} round />
      <Skeleton width="100%" height={54} round />
    </>
  );
}

/** A page with no better match: a summary card and a list under it. */
function PageShape() {
  return (
    <>
      <Surface>
        <Skeleton width="45%" height={20} />
        <Skeleton width="100%" height={110} style={{ borderRadius: radius.md }} />
      </Surface>
      <ListShape rows={3} />
    </>
  );
}

export const SHAPES = {
  page: PageShape,
  list: ListShape,
  cards: CardsShape,
  detail: DetailShape,
  form: FormShape,
  chart: ChartShape,
  calendar: CalendarShape,
  chat: ChatShape,
  feed: FeedShape,
  rows: RowsShape,
  text: TextShape,
  buttons: ButtonsShape,
};

export type SkeletonShape = keyof typeof SHAPES;
