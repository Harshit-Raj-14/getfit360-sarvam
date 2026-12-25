import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import type { ChatMessage } from '@/api/dietitianTypes';
import { useTheme } from '@/theme';

/** How far one of this user's own messages has got. */
export type TickStatus = 'sending' | 'failed' | 'sent' | 'delivered' | 'read';

export const tickStatusOf = (message: Pick<ChatMessage, 'deliveredAt' | 'readAt'>): TickStatus =>
  message.readAt ? 'read' : message.deliveredAt ? 'delivered' : 'sent';

/** Read out in place of the little picture. */
export const TICK_SAYS: Record<TickStatus, string> = {
  sending: 'Sending',
  failed: 'Not sent',
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
};

const ICON: Record<TickStatus, keyof typeof Ionicons.glyphMap> = {
  sending: 'time-outline',
  failed: 'alert-circle',
  sent: 'checkmark',
  delivered: 'checkmark-done',
  read: 'checkmark-done',
};

/** Two ticks for "read" on a bubble in the brand colour: a light blue that shows on the green. */
const READ_ON_BRAND = '#8FD8FF';

/**
 * The ticks of a chat app: one grey for sent, two grey for delivered, two blue for read, and a
 * clock while it is still on its way. `onBrand` draws them for a bubble in the brand colour:
 * pale for sent and delivered, light blue for read.
 */
export const Ticks = React.memo(function Ticks({ status, size = 15, onBrand }: { status: TickStatus; size?: number; onBrand?: boolean }) {
  const { c } = useTheme();
  const color = onBrand
    ? status === 'read'
      ? READ_ON_BRAND
      : c.onBrand
    : status === 'read'
      ? c.route
      : status === 'failed'
        ? c.danger
        : c.textFaint;
  return (
    <Ionicons
      name={ICON[status]}
      size={size}
      color={color}
      style={onBrand && status !== 'read' ? { opacity: 0.75 } : undefined}
      accessibilityLabel={TICK_SAYS[status]}
    />
  );
});
