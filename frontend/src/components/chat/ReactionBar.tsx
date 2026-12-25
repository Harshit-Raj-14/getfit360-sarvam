import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Animated, BackHandler, Pressable, StyleSheet, View } from 'react-native';
import { tap } from '@/components/Button';
import { T } from '@/components/T';
import { radius, useTheme } from '@/theme';

/** What a message can be answered with in one tap. */
export const REACTIONS = ['❤️', '👍', '😂', '😮', '🙏', '🔥'];

const CELL = 44;
const PAD = 6;
const GAP = 6;
const ACTIONS_HEIGHT = 44;
/** The size of the menu, for the screen to place it above a bubble. */
export const BAR_WIDTH = REACTIONS.length * CELL + PAD * 2;
const BAR_HEIGHT = CELL + PAD * 2;
/** How tall the menu is: the emoji only go on a message from the other person. */
export const menuHeight = (canReact: boolean) => ACTIONS_HEIGHT + (canReact ? BAR_HEIGHT + GAP : 0);

interface Props {
  /** Where the menu goes, measured from the top left of the view it is drawn in. */
  top: number;
  left: number;
  /** Whether the message can be reacted to: only the person it was sent to can. */
  canReact: boolean;
  /** The reaction already on the message: picking it again takes it off. */
  current: string | null;
  onPick: (emoji: string) => void;
  onReply: () => void;
  onCopy: () => void;
  onClose: () => void;
}

/**
 * What opens on a long press of a message: a row of emoji to react with (on a message from
 * the other person), and under it Reply and Copy. A tap anywhere else puts it away.
 */
export function ReactionBar({ top, left, canReact, current, onPick, onReply, onCopy, onClose }: Props) {
  const { c } = useTheme();
  const [life] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.spring(life, { toValue: 1, friction: 6, tension: 170, useNativeDriver: true }).start();
  }, [life]);

  // Android's back button closes the menu before it leaves the conversation.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  const lifted = { backgroundColor: c.surface, borderColor: c.border };

  return (
    // Not one thing to a screen reader, or what is inside could not be reached.
    <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false}>
      <Animated.View
        accessibilityRole="menu"
        style={[
          styles.menu,
          {
            top,
            left,
            opacity: life,
            transform: [{ scale: life.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }, { translateY: life.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
          },
        ]}
      >
        {canReact && (
          <View style={[styles.bar, styles.lifted, lifted]}>
            {REACTIONS.map(emoji => {
              const on = emoji === current;
              return (
                <Pressable
                  key={emoji}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={on ? `Remove your ${emoji}` : `React with ${emoji}`}
                  onPress={() => {
                    tap();
                    onPick(emoji);
                  }}
                  style={({ pressed }) => [styles.cell, on && { backgroundColor: c.brandSoft }, pressed && { transform: [{ scale: 1.3 }] }]}
                >
                  <T style={styles.emoji}>{emoji}</T>
                </Pressable>
              );
            })}
          </View>
        )}
        <View style={[styles.actions, styles.lifted, lifted]}>
          <Action icon="arrow-undo-outline" label="Reply" onPress={onReply} />
          <View style={[styles.divider, { backgroundColor: c.border }]} />
          <Action icon="copy-outline" label="Copy" onPress={onCopy} />
        </View>
      </Animated.View>
    </Pressable>
  );
}

function Action({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.action, pressed && { opacity: 0.6 }]}
    >
      <Ionicons name={icon} size={18} color={c.text} />
      <T v="label">{label}</T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  menu: { position: 'absolute', width: BAR_WIDTH, gap: GAP },
  // Lifts the menu off the messages under it.
  lifted: {
    borderWidth: StyleSheet.hairlineWidth,
    elevation: 8,
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  bar: { flexDirection: 'row', height: BAR_HEIGHT, padding: PAD - StyleSheet.hairlineWidth, borderRadius: radius.pill },
  cell: { width: CELL, height: CELL, borderRadius: CELL / 2, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 25, lineHeight: 31 },
  actions: { flexDirection: 'row', alignItems: 'center', height: ACTIONS_HEIGHT, borderRadius: radius.md },
  action: { flex: 1, height: ACTIONS_HEIGHT, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  divider: { width: StyleSheet.hairlineWidth, height: 22 },
});
