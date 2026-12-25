import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { tap } from '@/components/Button';
import { T } from '@/components/T';
import { useTheme } from '@/theme';
import { DateChip } from './DateChip';
import type { ChatRow } from './rows';
import { TICK_SAYS, Ticks } from './Ticks';

/** Where a bubble is on the screen, for placing the menu above it. */
export interface Anchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The message a menu was opened on. */
export interface Pressed {
  id: string;
  body: string;
  mine: boolean;
  reaction: string | null;
}

interface Props extends ChatRow {
  /** Asked for by a long press on a sent message (or a double tap on one from the other person). */
  onMenu: (message: Pressed, anchor: Anchor) => void;
  /** A tap on a message that could not be sent. */
  onRetry: (rowKey: string, body: string) => void;
  /** A tap on the meal plan a message carries. */
  onOpenPlan: (planId: string) => void;
}

/** Two taps closer together than this are a double tap. */
const DOUBLE_TAP_MS = 280;

const ROUND = 18;
/** The corner between two bubbles of the same person. */
const JOINED = 6;
/** The corner the bubble "speaks" from: the bottom one on its owner's side. */
const TAIL = 4;

/**
 * One message. Mine on the right in the brand colour with its ticks, theirs on the left.
 * A message that answers an earlier one shows that one above its words; one that carries a
 * meal plan shows the plan as a card that opens it.
 * Drawn again only when something about this one message changed.
 */
export const Bubble = React.memo(function Bubble({
  rowKey,
  id,
  body,
  mine,
  time,
  status,
  reaction,
  replyBody,
  replyWho,
  planId,
  planName,
  dateLabel,
  joinsAbove,
  joinsBelow,
  fresh,
  onMenu,
  onRetry,
  onOpenPlan,
}: Props) {
  const { c } = useTheme();
  const box = useRef<View>(null);
  const lastTap = useRef(0);
  const failed = status === 'failed';
  // Only a message the server has can be answered, copied or reacted to.
  const sent = id !== null;

  // A message that has just been written or has just arrived slides in. One scrolled back into view does not.
  const [enter] = useState(() => new Animated.Value(fresh ? 0 : 1));
  useEffect(() => {
    Animated.spring(enter, { toValue: 1, friction: 8, tension: 140, useNativeDriver: true }).start();
  }, [enter]);

  function openMenu() {
    if (!id) return;
    box.current?.measureInWindow((x, y, width, height) => onMenu({ id, body, mine, reaction }, { x, y, width, height }));
  }

  function onPress() {
    if (failed) {
      tap();
      onRetry(rowKey, body);
      return;
    }
    // A double tap is the quick way to react, so it is for the other person's messages.
    if (!sent || mine) return;
    const now = Date.now();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      openMenu();
    } else {
      lastTap.current = now;
    }
  }

  const corners = mine
    ? { borderTopRightRadius: joinsAbove ? JOINED : ROUND, borderBottomRightRadius: joinsBelow ? JOINED : TAIL }
    : { borderTopLeftRadius: joinsAbove ? JOINED : ROUND, borderBottomLeftRadius: joinsBelow ? JOINED : TAIL };
  const ink = mine ? c.onBrand : c.text;
  const says = `${mine ? 'You' : 'They'} said: ${body}. ${planName ? `Meal plan: ${planName}. ` : ''}${time}${status ? `. ${TICK_SAYS[status]}` : ''}${reaction ? `. Reaction ${reaction}` : ''}`;

  return (
    <Animated.View
      style={{
        marginTop: joinsAbove ? 2 : 10,
        opacity: enter,
        transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
      }}
    >
      {dateLabel && <DateChip label={dateLabel} />}
      <View style={[styles.line, { justifyContent: mine ? 'flex-end' : 'flex-start' }]}>
        <Pressable
          ref={box}
          // Kept as a real view on Android, or it could not be measured for the menu.
          collapsable={false}
          accessibilityRole={sent || failed ? 'button' : 'text'}
          accessibilityLabel={says}
          accessibilityHint={failed ? 'Tap to send it again' : sent ? 'Long press to reply, copy or react' : undefined}
          disabled={!sent && !failed}
          delayLongPress={260}
          onLongPress={sent ? openMenu : undefined}
          onPress={onPress}
          style={({ pressed }) => [
            styles.bubble,
            corners,
            { backgroundColor: mine ? c.brand : c.surface },
            reaction !== null && styles.withReaction,
            (failed || status === 'sending') && { opacity: 0.7 },
            pressed && { opacity: 0.85 },
          ]}
        >
          {replyBody !== null && (
            <View style={[styles.quote, { backgroundColor: mine ? 'rgba(255,255,255,0.18)' : c.surfaceAlt, borderLeftColor: mine ? c.onBrand : c.brand }]}>
              <T style={[styles.quoteWho, { color: mine ? c.onBrand : c.brand }]}>{replyWho}</T>
              <T numberOfLines={2} style={[styles.quoteWords, { color: ink }, mine && { opacity: 0.85 }]}>
                {replyBody}
              </T>
            </View>
          )}

          {planId !== null && (
            <Pressable
              // No role of its own: on the web a button inside the bubble's button is not allowed.
              accessibilityLabel={`Open the meal plan ${planName}`}
              onPress={() => {
                tap();
                onOpenPlan(planId);
              }}
              style={({ pressed }) => [styles.plan, { backgroundColor: mine ? 'rgba(255,255,255,0.18)' : c.brandSoft }, pressed && { opacity: 0.7 }]}
            >
              <View style={[styles.planIcon, { backgroundColor: mine ? c.onBrand : c.brand }]}>
                <Ionicons name="restaurant" size={16} color={mine ? c.brand : c.onBrand} />
              </View>
              <View style={{ flex: 1 }}>
                <T style={[styles.planKind, { color: ink }, mine && { opacity: 0.8 }]}>MEAL PLAN</T>
                <T numberOfLines={2} style={[styles.planName, { color: ink }]}>
                  {planName}
                </T>
              </View>
              <Ionicons name="chevron-forward" size={16} color={ink} />
            </Pressable>
          )}

          {/* The time and ticks have a line of their own under the words, so on no phone can they sit on top of them. */}
          <View>
            <T style={[styles.body, { color: ink }]}>{body}</T>
            <View style={styles.meta}>
              <T style={[styles.time, { color: mine ? c.onBrand : c.textFaint }, mine && { opacity: 0.75 }]}>{time}</T>
              {status && <Ticks status={status} size={15} onBrand />}
            </View>
          </View>
          {reaction !== null && <ReactionPill key={reaction} emoji={reaction} mine={mine} />}
        </Pressable>
      </View>
      {failed && (
        <T v="caption" color="danger" style={styles.failed}>
          Not sent. Tap to retry
        </T>
      )}
    </Animated.View>
  );
});

/** The emoji the receiver put on a message, on the bubble's bottom edge. It pops in when it is given. */
function ReactionPill({ emoji, mine }: { emoji: string; mine: boolean }) {
  const { c } = useTheme();
  const [pop] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.spring(pop, { toValue: 1, friction: 4, tension: 200, useNativeDriver: true }).start();
  }, [pop]);
  return (
    <Animated.View
      style={[styles.pill, { backgroundColor: c.surfaceAlt, borderColor: c.bg, opacity: pop, transform: [{ scale: pop }] }]}
    >
      <T style={styles.pillEmoji}>{emoji}</T>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row' },
  bubble: {
    maxWidth: '80%',
    borderRadius: ROUND,
    paddingHorizontal: 13,
    paddingTop: 9,
    paddingBottom: 6,
    elevation: 1,
    shadowColor: '#000000',
    shadowOpacity: 0.06,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
  // Room under the bubble for the reaction that hangs off its edge.
  withReaction: { marginBottom: 16 },
  body: { fontSize: 16, lineHeight: 22 },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, marginTop: 2, minWidth: 84 },
  quote: { borderLeftWidth: 3, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 5, marginBottom: 6, marginHorizontal: -3 },
  quoteWho: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
  quoteWords: { fontSize: 14, lineHeight: 19 },
  plan: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, padding: 10, marginBottom: 6, marginHorizontal: -3, minWidth: 210 },
  planIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  planKind: { fontSize: 10, lineHeight: 13, fontWeight: '700', letterSpacing: 0.8 },
  planName: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  time: { fontSize: 11, lineHeight: 15, fontWeight: '500' },
  pill: {
    position: 'absolute',
    // On the left, clear of the time and ticks at the right.
    left: 10,
    bottom: -16,
    minWidth: 30,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillEmoji: { fontSize: 13, lineHeight: 18 },
  failed: { textAlign: 'right', marginTop: 3, marginRight: 4 },
});
