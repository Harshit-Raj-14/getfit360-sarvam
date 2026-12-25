import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRequestProduct } from '@/hooks/queries';
import { radius, useTheme } from '@/theme';
import { Button } from './Button';
import { T } from './T';
import { InlineError } from './ui';

/**
 * Shown when a scanned barcode is in neither our catalogue nor the product database, and a
 * web search did not find it either. The user can ask for the
 * product to be added: that sends the barcode to the team, who add products by hand.
 */
export function MissingProduct({ barcode, onClose }: { barcode: string; onClose: () => void }) {
  const { c } = useTheme();
  const request = useRequestProduct();
  // Remembered per barcode, so scanning another unknown pack offers the button again.
  const [sentFor, setSentFor] = useState<string | null>(null);
  const sent = sentFor === barcode;

  return (
    <View style={[styles.card, { backgroundColor: c.surface }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        hitSlop={12}
        onPress={onClose}
        style={({ pressed }) => [styles.close, { backgroundColor: c.surfaceAlt, opacity: pressed ? 0.6 : 1 }]}
      >
        <Ionicons name="close" size={18} color={c.text} />
      </Pressable>
      <T style={styles.emoji}>{sent ? '🙌' : '🔍'}</T>
      <T v="strong" center>
        {sent ? 'Thanks, we have your request' : "We couldn't find this product"}
      </T>
      <T v="small" color="textMuted" center>
        {sent
          ? 'We will add it as soon as we can. Until then, try searching for it by name.'
          : `Let us know and we will add it. We only get the barcode number (${barcode}).`}
      </T>
      {!sent && (
        <Button
          title="Let us know"
          icon="paper-plane-outline"
          small
          loading={request.isPending}
          onPress={() => request.mutate(barcode, { onSuccess: () => setSentFor(barcode) })}
        />
      )}
      {sent && <Button title="Done" variant="secondary" small onPress={onClose} />}
      {request.isError && !sent && <InlineError error={request.error} />}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: 'center', gap: 8, padding: 18, borderRadius: radius.md },
  emoji: { fontSize: 30, lineHeight: 38 },
  close: { position: 'absolute', top: 10, right: 10, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
});
