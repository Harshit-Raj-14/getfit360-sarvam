import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Image,
  Linking,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import type { DailyPick, MealType } from '@/api/types';
import { useDailyPicks } from '@/hooks/queries';
import { mealTypeForNow } from '@/lib/dates';
import { draftStore } from '@/lib/draft';
import { foodLabel, foodToItem } from '@/lib/nutrition';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { type ColorName, radius, space, useTheme } from '@/theme';
import { Button } from './Button';
import { ScorePill } from './Score';
import { T } from './T';

/**
 * Today's recommendations: a meal for when the user does not know what to eat, and a
 * packaged snack for when they are peckish. Both are chosen in the control panel (or picked
 * automatically). Shows nothing while loading, when offline, or when both are switched off.
 */
export function PicksOfTheDay({ date }: { date: string }) {
  const picks = useDailyPicks(date).data;
  const cards: React.ReactElement[] = [];
  if (picks?.meal) {
    const now = mealTypeForNow();
    const mealType = picks.meal.food.mealTypes?.includes(now) ? now : picks.meal.food.mealTypes?.[0];
    cards.push(<PickCard key="meal" video pick={picks.meal} title="Meal of the day" label="Meal of the Day" emoji="" darkTint="gradeBSoft" mealType={mealType} />);
  }
  if (picks?.product) {
    cards.push(<PickCard key="product" buy pick={picks.product} title="Snack of the day" label="Snack of the Day" emoji="" darkTint="brandSoft" mealType="snack" />);
  }
  if (cards.length === 0) return null;
  if (cards.length === 1) return cards[0];
  return <PickSlides cards={cards} />;
}

/** How long each pick stays before the next one comes in: the same pace as the welcome slides. */
const SLIDE_MS = 4000;

/**
 * The picks one at a time, moving on by themselves like the welcome slides on the sign-in
 * page. They go round in a circle: swiped either way, the next one is always there, and on
 * their own they always move the same way. They wait while a finger is on them, and stay put
 * for someone who has asked their phone for less motion.
 *
 * The circle is a strip with a copy of the last card before the first and a copy of the first
 * after the last. Landing on a copy jumps, unseen, to the real card it copies.
 */
/** The space between two cards as they slide past each other. */
const GAP = 12;

function PickSlides({ cards }: { cards: React.ReactElement[] }) {
  const { c } = useTheme();
  const scroller = useRef<ScrollView>(null);
  const count = cards.length;
  /** One page of the strip: a card's width plus the gap after it. */
  const [width, setWidth] = useState(0);
  /** The page shown on the strip: 0 and count + 1 are the copies. */
  const [page, setPage] = useState(1);
  const [held, setHeld] = useState(false);
  const [still, setStill] = useState(false);
  /** A finger is moving the strip, or it is still gliding after one let go. */
  const dragging = useRef(false);
  const index = (page - 1 + count) % count;

  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(on => live && setStill(on))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);

  // Starts on the first real card, not the copy before it.
  useEffect(() => {
    if (width) scroller.current?.scrollTo({ x: width, animated: false });
  }, [width]);

  // Moves on after a pause, always the same way. Swiping changes `page`, which restarts the wait.
  useEffect(() => {
    if (!width || held || still) return;
    const timer = setTimeout(() => scroller.current?.scrollTo({ x: (page + 1) * width, animated: true }), SLIDE_MS);
    return () => clearTimeout(timer);
  }, [page, width, held, still]);

  /** On a copy: over to the real card, which looks the same. */
  function wrap(x: number) {
    if (Math.abs(x) < 1) {
      scroller.current?.scrollTo({ x: count * width, animated: false });
      setPage(count);
    } else if (Math.abs(x - (count + 1) * width) < 1) {
      scroller.current?.scrollTo({ x: width, animated: false });
      setPage(1);
    }
  }

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    if (!width) return;
    const x = e.nativeEvent.contentOffset.x;
    const shown = Math.round(x / width);
    if (shown !== page && shown >= 0 && shown <= count + 1) setPage(shown);
    // The pick that moved on by itself has no end of a swipe to wait for.
    if (!dragging.current) wrap(x);
  }

  const strip = [cards[count - 1], ...cards, cards[0]];

  return (
    <View style={{ gap: 10 }}>
      <View onLayout={e => setWidth(Math.round(e.nativeEvent.layout.width) + GAP)}>
        <ScrollView
          ref={scroller}
          horizontal
          pagingEnabled
          // A gap's width past the right edge, so each page is a card plus its gap and the cards don't touch as they slide.
          style={{ marginRight: -GAP }}
          contentOffset={{ x: width, y: 0 }}
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={onScroll}
          onTouchStart={() => setHeld(true)}
          onTouchEnd={() => setHeld(false)}
          onTouchCancel={() => setHeld(false)}
          onScrollBeginDrag={() => {
            dragging.current = true;
          }}
          onScrollEndDrag={() => {
            // Its glide ends on a page, and landing on a copy is caught as it ends.
            dragging.current = false;
            setHeld(false);
          }}
          onMomentumScrollEnd={e => {
            wrap(e.nativeEvent.contentOffset.x);
          }}
        >
          {/* Each page is as tall as the tallest card, so the page below does not jump as they change. */}
          {strip.map((card, i) => (
            <View key={`${card.key}-${i}`} style={{ width, paddingRight: GAP }}>
              {card}
            </View>
          ))}
        </ScrollView>
      </View>

      <View style={styles.dots}>
        {cards.map((card, i) => (
          <View key={card.key} style={[styles.dot, { backgroundColor: i === index ? c.brand : c.border }, i === index && styles.dotOn]} />
        ))}
      </View>
    </View>
  );
}

interface CardProps {
  pick: DailyPick;
  title: string;
  label: string;
  /** The card colour in dark mode, which keeps its earlier look. */
  darkTint: ColorName;
  emoji: string;
  /** The meal the food is added to. */
  mealType?: MealType;
  /** Offers a YouTube video of the dish being made. */
  video?: boolean;
  /** Offers a way to buy the product. */
  buy?: boolean;
}

function PickCard({ pick, title, label, emoji, darkTint, mealType, video, buy }: CardProps) {
  const { c, isDark } = useTheme();
  const { food, note } = pick;

  /** The video the team chose for the day; without one, YouTube's own results for the dish. */
  function watch() {
    const url = pick.videoUrl || `https://www.youtube.com/results?search_query=${encodeURIComponent(`${food.name} recipe`)}`;
    Linking.openURL(url).catch(() => toast("YouTube couldn't be opened"));
  }

  /** The shop the team chose for the day; without one, a search of the shops for the product. */
  function buyNow() {
    const url = pick.buyUrl || `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(foodLabel(food))}`;
    Linking.openURL(url).catch(() => toast("The shop couldn't be opened"));
  }

  /** Starts a meal with this food; the amount can be changed before saving. */
  function add() {
    draftStore.start({ inputMethod: 'manual', items: [foodToItem(food)], ...(mealType ? { mealType } : {}) });
    router.push('/log/review');
  }

  return (
    // Light mode: the whole card a light teal, with white rows and a white title pill on it.
    // Dark mode keeps its earlier look: a green-tinted card with a plain title.
    <View style={[styles.card, isDark ? { backgroundColor: c[darkTint] } : { backgroundColor: c.pickFill }]}>
      {isDark ? (
        <T v="strong">
          {title} {emoji}
        </T>
      ) : (
        <>
          <View style={[styles.pill, { backgroundColor: c.pickAccentSoft }]}>
            <Ionicons name="sparkles" size={13} color={c.pickAccent} />
            <T v="label" color="pickAccent">
              {title} {emoji}
            </T>
          </View>
        </>
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${foodLabel(food)}. See its rating`}
        onPress={() => router.push({ pathname: '/ratings/[id]', params: { id: food.id, from: 'pick' } })}
        style={({ pressed }) => [styles.food, { backgroundColor: c.pickInner, opacity: pressed ? 0.75 : 1 }]}
      >
        {food.imageUrl ? (
          <Image source={{ uri: food.imageUrl }} style={[styles.photo, { backgroundColor: c.surfaceAlt }]} resizeMode={food.barcode ? 'contain' : 'cover'} />
        ) : (
          <View style={[styles.photo, styles.centered, { backgroundColor: c.surfaceAlt }]}>
            <T style={styles.emoji}>{emoji}</T>
          </View>
        )}
        <View style={{ flex: 1, gap: 3 }}>
          <T v="strong" numberOfLines={2}>
            {foodLabel(food)}
          </T>
          <T v="caption" color="textMuted" num>
            {fmt(food.caloriesKcal)} kcal · {fmt(food.proteinG)} g protein · {food.servingQty} {food.servingUnit}
          </T>
          {note && (
            <T v="small" color="textMuted" numberOfLines={2}>
              {note}
            </T>
          )}
        </View>
        {food.rating && <ScorePill rating={food.rating} word />}
        <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
      </Pressable>

      {/* The video or the shop, and the add button, share one line; the words are kept short so both fit. */}
      <View style={styles.actions}>
        {video && (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`Watch how to make ${food.name} on YouTube`}
            onPress={watch}
            style={({ pressed }) => [styles.video, { backgroundColor: c.pickInner, opacity: pressed ? 0.75 : 1 }]}
          >
            <Ionicons name="logo-youtube" size={20} color="#E5372B" />
            <T v="label" numberOfLines={1} style={{ flexShrink: 1 }}>
              {pick.videoUrl ? 'Watch recipe' : 'Find recipe'}
            </T>
          </Pressable>
        )}
        {buy && (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`Buy ${foodLabel(food)}`}
            onPress={buyNow}
            style={({ pressed }) => [styles.video, { backgroundColor: c.pickInner, opacity: pressed ? 0.75 : 1 }]}
          >
            <Ionicons name="cart" size={19} color={c.brand} />
            <T v="label" numberOfLines={1} style={{ flexShrink: 1 }}>
              Buy now
            </T>
          </Pressable>
        )}
        <Button title={video || buy ? 'Add to meal' : 'Add to your meal'} icon="add-circle" onPress={add} style={styles.add} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Grows to the page it is on, so two picks side by side are the same height.
  card: { flexGrow: 1, borderRadius: radius.lg, overflow: 'hidden', padding: space.lg + 2, gap: 14 },
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dotOn: { width: 18 },
  // The app's main green, a little shorter than a page's main button so it suits a card.
  add: { flex: 1, minHeight: 46 },
  // At the bottom of the card, so the buttons line up on both picks whatever is above them.
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 'auto' },
  video: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, paddingHorizontal: 10, borderRadius: radius.pill },
  // Takes the card's spare height, so the white box is as tall on both picks as on the taller one.
  food: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.md },
  photo: { width: 60, height: 60, borderRadius: 12 },
  centered: { alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 28, lineHeight: 34 },
});
