import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { tap } from '@/components/Button';
import { T } from '@/components/T';
import { InlineError } from '@/components/ui';
import { dictateMessage } from '@/hooks/queries';
import { useSpeech } from '@/hooks/useSpeech';
import { useTranslate } from '@/i18n';
import { font, radius, useTheme } from '@/theme';

/** The server takes messages up to this long. */
export const MAX_MESSAGE = 1000;
/** From here on the box says how much room is left. */
const COUNT_FROM = MAX_MESSAGE - 100;

const LINE = 21;
const BOX_PAD = 10;
/** The box grows with what is typed, up to about this many lines, and scrolls after that. */
const MAX_LINES = 5;

interface Props {
  onSend: (body: string) => void;
  /** Short things to say, offered above the box while it is empty. A tap puts one in the box, to send or change. */
  suggestions?: readonly string[];
  /** Words already in the box when the conversation opens, e.g. "About Monday, 5 Oct: ". */
  startWith?: string;
  /** The message being answered: shown above the box until it is sent or let go. */
  replyingTo?: { who: string; body: string } | null;
  onCancelReply?: () => void;
  /** When set, a button beside the box for sending something other than words: a dietitian's meal plan. */
  onAttach?: () => void;
}

/**
 * The box at the bottom of a conversation. It keeps what is being typed to itself, so that
 * typing does not redraw the messages above it.
 */
export function Composer({ onSend, suggestions, startWith, replyingTo, onCancelReply, onAttach }: Props) {
  const { c } = useTheme();
  const [text, setText] = useState(startWith ?? '');
  const input = useRef<TextInput>(null);
  const body = text.trim();
  const tr = useTranslate();

  // Speaking instead of typing. The words land in the box, to read and change: nothing is sent by itself.
  const speech = useSpeech(words => setText(before => [before.trim(), words].filter(Boolean).join(' ').slice(0, MAX_MESSAGE)), {
    write: dictateMessage,
    hint: 'Tap the microphone, say your message, then tap again.',
  });
  const ready = body.length > 0;

  // Choosing a message to answer is the start of writing the answer.
  const answering = replyingTo?.body;
  useEffect(() => {
    if (answering) input.current?.focus();
  }, [answering]);

  // The send button fills with the brand colour when there is something to send.
  const [lit] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.spring(lit, { toValue: ready ? 1 : 0, friction: 6, tension: 180, useNativeDriver: true }).start();
  }, [lit, ready]);

  function send() {
    if (!ready) return;
    tap();
    onSend(body);
    // The keyboard stays up for the next message.
    setText('');
  }

  return (
    <View style={[styles.area, { backgroundColor: c.surface, borderTopColor: c.border }]}>
      {replyingTo && (
        <View style={[styles.replying, { backgroundColor: c.bg, borderLeftColor: c.brand }]}>
          <View style={{ flex: 1 }}>
            <T v="caption" color="brand" style={{ fontWeight: '700' }}>
              Replying to {replyingTo.who}
            </T>
            <T v="small" color="textMuted" numberOfLines={1}>
              {replyingTo.body.replace(/\s+/g, ' ')}
            </T>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Stop replying" hitSlop={10} onPress={onCancelReply}>
            <Ionicons name="close-circle" size={22} color={c.textFaint} />
          </Pressable>
        </View>
      )}

      {suggestions && suggestions.length > 0 && text.length === 0 && !replyingTo && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.suggestions}>
          {suggestions.map(suggestion => (
            <Pressable
              key={suggestion}
              accessibilityRole="button"
              accessibilityLabel={`Write: ${suggestion}`}
              onPress={() => {
                tap();
                setText(suggestion);
                input.current?.focus();
              }}
              style={({ pressed }) => [styles.suggestion, { backgroundColor: c.brandSoft }, pressed && { opacity: 0.7 }]}
            >
              <T v="label" color="brand">
                {suggestion}
              </T>
            </Pressable>
          ))}
        </ScrollView>
      )}

      {!!speech.error && (
        <View style={styles.error}>
          <InlineError error={speech.error} />
        </View>
      )}

      <View style={styles.row}>
        {onAttach && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send a meal plan"
            hitSlop={6}
            onPress={() => {
              tap();
              onAttach();
            }}
            style={({ pressed }) => [styles.send, { backgroundColor: c.brandSoft }, pressed && { opacity: 0.7 }]}
          >
            <Ionicons name="restaurant" size={19} color={c.brand} />
          </Pressable>
        )}
        <View style={[styles.box, { backgroundColor: c.bg, borderColor: c.border }]}>
          <TextInput
            ref={input}
            accessibilityLabel="Write a message"
            placeholder={speech.listening ? tr('Listening…') : tr('Message')}
            placeholderTextColor={c.textFaint}
            value={text}
            onChangeText={setText}
            maxLength={MAX_MESSAGE}
            multiline
            // A browser would start the box two lines tall; a phone starts it at one and lets it grow.
            {...(Platform.OS === 'web' ? { numberOfLines: 1 } : null)}
            // The browser's own focus ring would cut across the rounded box.
            style={[font, styles.input, { color: c.text }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
          />
        </View>
        {speech.supported && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={speech.listening ? 'Stop listening' : 'Speak your message'}
            accessibilityState={{ busy: speech.working }}
            disabled={speech.working}
            hitSlop={6}
            onPress={() => {
              tap();
              if (speech.listening) void speech.stop();
              else void speech.start();
            }}
            style={({ pressed }) => [styles.send, { backgroundColor: speech.listening ? c.danger : c.brandSoft }, pressed && { opacity: 0.7 }]}
          >
            {speech.working ? <ActivityIndicator size="small" color={c.brand} /> : <Ionicons name={speech.listening ? 'stop' : 'mic'} size={20} color={speech.listening ? '#fff' : c.brand} />}
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send message"
          accessibilityState={{ disabled: !ready }}
          disabled={!ready}
          hitSlop={6}
          onPress={send}
          style={({ pressed }) => [styles.send, { backgroundColor: c.surfaceAlt }, pressed && { opacity: 0.8 }]}
        >
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              styles.sendLit,
              { backgroundColor: c.brand, opacity: lit, transform: [{ scale: lit.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }] },
            ]}
          />
          <Ionicons name="send" size={19} color={ready ? c.onBrand : c.textFaint} style={styles.sendIcon} />
        </Pressable>
      </View>

      {text.length >= COUNT_FROM && (
        <T v="caption" num color={text.length >= MAX_MESSAGE ? 'danger' : 'textFaint'} style={styles.count}>
          {text.length} / {MAX_MESSAGE}
        </T>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  area: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, paddingBottom: 8, gap: 8 },
  suggestions: { gap: 8, paddingHorizontal: 12 },
  replying: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderLeftWidth: 3,
  },
  suggestion: { height: 34, paddingHorizontal: 14, borderRadius: radius.pill, justifyContent: 'center' },
  // Keeps the layout phone-shaped on tablets and the web, as Screen does.
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, width: '100%', maxWidth: 560, alignSelf: 'center' },
  box: { flex: 1, borderWidth: 1, borderRadius: 23, paddingHorizontal: 16 },
  input: {
    fontSize: 16,
    lineHeight: LINE,
    minHeight: LINE + BOX_PAD * 2 + 2,
    maxHeight: LINE * MAX_LINES + BOX_PAD * 2,
    paddingTop: BOX_PAD,
    paddingBottom: BOX_PAD,
    textAlignVertical: 'center',
  },
  send: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  sendLit: { borderRadius: 23 },
  error: { paddingHorizontal: 12, width: '100%', maxWidth: 560, alignSelf: 'center' },
  // The paper plane leans right; this puts it back in the middle of the circle.
  sendIcon: { marginLeft: 3 },
  count: { textAlign: 'right', paddingHorizontal: 20, width: '100%', maxWidth: 560, alignSelf: 'center' },
});
