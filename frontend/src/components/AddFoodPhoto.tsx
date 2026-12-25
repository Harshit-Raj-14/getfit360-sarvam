import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { errorMessage } from '@/api/errors';
import { useContributePhoto } from '@/hooks/queries';
import { pickMealPhoto } from '@/lib/photo';
import { radius, useTheme } from '@/theme';
import { Button, tap } from './Button';
import { Sheet } from './Sheet';
import { T } from './T';

const IN_WORDS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

/** "first", "second" ... "tenth", then "11th", "12th", "21st"... */
function ordinal(n: number): string {
  if (n >= 1 && n <= IN_WORDS.length) return IN_WORDS[n - 1];
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

interface Props {
  food: { id: string; name: string };
  /** A photo this user sent earlier is still waiting to be looked at. */
  pending?: boolean;
  /** Just the round plus button, for a row in a list; otherwise the whole invitation. */
  compact?: boolean;
}

/**
 * A food with no photo asks for one. Anyone can send a photo of the pack; the team looks at
 * it before it shows in the app, and the user is thanked by the number of photos they have sent.
 */
export function AddFoodPhoto({ food, pending, compact }: Props) {
  const { c } = useTheme();
  const send = useContributePhoto();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** How many photos this user has sent, once this one has gone. */
  const [thanks, setThanks] = useState<number | null>(null);
  const sent = pending || thanks !== null;

  async function pick(source: 'camera' | 'library') {
    setError(null);
    try {
      const photo = await pickMealPhoto(source);
      if (!photo) return;
      setBusy(true);
      const { contributions } = await send.mutateAsync({ foodId: food.id, imageBase64: photo.base64 });
      setThanks(contributions);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const start = () => {
    tap();
    setError(null);
    setOpen(true);
  };

  return (
    <>
      {compact ? (
        !sent && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Add a photo of ${food.name}`}
            hitSlop={8}
            onPress={start}
            style={({ pressed }) => [styles.plus, { backgroundColor: c.brand, borderColor: c.surface }, pressed && styles.pressed]}
          >
            <Ionicons name="add" size={14} color={c.onBrand} />
          </Pressable>
        )
      ) : sent ? (
        <View style={[styles.invite, { backgroundColor: c.brandSoft }]}>
          <Ionicons name="checkmark-circle" size={22} color={c.brand} />
          <T v="small" style={styles.fill}>
            <T v="label">Thank you for your photo. </T>
            Our team is checking it, and it will show here soon.
          </T>
        </View>
      ) : (
        <Pressable accessibilityRole="button" onPress={start} style={({ pressed }) => [styles.invite, { backgroundColor: c.brandSoft }, pressed && styles.pressed]}>
          <View style={[styles.camera, { backgroundColor: c.brand }]}>
            <Ionicons name="camera" size={18} color={c.onBrand} />
          </View>
          <View style={styles.fill}>
            <T v="label">Want to contribute to our app?</T>
            <T v="caption" color="textMuted">
              Add a photo. This one has none yet, and yours helps everyone who looks it up.
            </T>
          </View>
          <Ionicons name="add-circle" size={26} color={c.brand} />
        </Pressable>
      )}

      <Sheet visible={open} onClose={() => setOpen(false)} title={thanks !== null ? 'Thank you!' : 'Want to contribute to our app?'}>
        {thanks !== null ? (
          <View style={styles.thanks}>
            <T style={styles.thanksEmoji}>🎉</T>
            <T v="h2" center>
              Thank you for your {ordinal(thanks)} contribution
            </T>
            <T v="small" color="textMuted" center>
              Our team will check your photo of {food.name}, and it will be in the app soon. Every photo makes GetFit 360 better for everyone.
            </T>
            <Button title="Done" onPress={() => setOpen(false)} />
          </View>
        ) : busy ? (
          <View style={styles.thanks}>
            <ActivityIndicator color={c.brand} />
            <T v="small" color="textMuted" center>
              Sending your photo…
            </T>
          </View>
        ) : (
          <>
            <T v="strong">Add a photo</T>
            <T v="small" color="textMuted">
              Take a clear photo of the front of the pack: {food.name}. Our team checks every photo before it shows in the app.
            </T>
            {error && (
              <T v="small" color="danger">
                {error}
              </T>
            )}
            <Button title="Take a photo" icon="camera-outline" onPress={() => pick('camera')} />
            <Button title="Choose from gallery" icon="images-outline" variant="secondary" onPress={() => pick('library')} />
          </>
        )}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  pressed: { opacity: 0.75 },
  plus: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  invite: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.md },
  camera: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  thanks: { alignItems: 'stretch', gap: 12, paddingVertical: 8 },
  thanksEmoji: { fontSize: 44, lineHeight: 54, textAlign: 'center' },
});
