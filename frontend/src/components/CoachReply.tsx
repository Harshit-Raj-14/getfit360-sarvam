import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { cacheDirectory, EncodingType, writeAsStringAsync } from 'expo-file-system/legacy';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet } from 'react-native';
import type { CoachAnswer, MealItem } from '@/api/types';
import { T } from '@/components/T';
import { Card } from '@/components/ui';
import { coachOnMeal } from '@/hooks/queries';
import { radius, useTheme } from '@/theme';

/** Where a player can read the spoken answer: the phone needs a file, a browser takes the data itself. */
async function soundUri(answer: CoachAnswer): Promise<string> {
  if (Platform.OS === 'web') return `data:${answer.mediaType};base64,${answer.audioBase64}`;
  const uri = `${cacheDirectory}coach-reply-${Date.now()}.mp3`;
  await writeAsStringAsync(uri, answer.audioBase64, { encoding: EncodingType.Base64 });
  return uri;
}

/**
 * The coach's answer to a meal, spoken and shown as text: in the language the meal was said in,
 * or for a photo or typed meal, the Indian language the app is set to. It speaks once by itself, about the meal as it was first understood. When it cannot
 * be had, nothing is shown: the meal can be saved without it.
 */
export function CoachReply({ items, language, logDate }: { items: MealItem[]; language: string; logDate: string }) {
  const { c } = useTheme();
  const [answer, setAnswer] = useState<CoachAnswer | null>(null);
  const [failed, setFailed] = useState(false);
  const player = useRef<AudioPlayer | null>(null);
  const first = useRef({ items, language, logDate });

  const play = useCallback(async () => {
    try {
      await player.current?.seekTo(0);
      player.current?.play();
    } catch {
      // The words are on the screen either way.
    }
  }, []);

  useEffect(() => {
    let gone = false;
    (async () => {
      try {
        const got = await coachOnMeal(first.current);
        if (gone) return;
        setAnswer(got);
        const uri = await soundUri(got);
        if (gone) return;
        player.current = createAudioPlayer(uri);
        player.current.play();
      } catch {
        if (!gone) setFailed(true);
      }
    })();
    return () => {
      gone = true;
      player.current?.remove();
      player.current = null;
    };
  }, []);

  if (failed && !answer) return null;
  return (
    <Card style={styles.card}>
      {answer ? (
        <>
          <Pressable accessibilityRole="button" accessibilityLabel="Hear the coach again" hitSlop={8} onPress={play} style={[styles.play, { backgroundColor: c.brand }]}>
            <Ionicons name="volume-high" size={20} color="#fff" />
          </Pressable>
          <T style={{ flex: 1 }}>{answer.text}</T>
        </>
      ) : (
        <>
          <ActivityIndicator color={c.brand} />
          <T v="small" color="textMuted">
            Your coach is thinking…
          </T>
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  play: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
