import React, { useState } from 'react';
import { Image, Pressable } from 'react-native';
import { useMealPhoto } from '@/lib/mealPhotos';
import { useTheme } from '@/theme';
import { PhotoViewer } from './PhotoViewer';

interface Props {
  /** The meal whose photo, kept on this device, is shown. */
  mealId?: string | null;
  /** A photo just taken for a meal that is not saved yet. Shown in preference to the kept one. */
  uri?: string | null;
  size?: number;
  /** Corner radius; defaults to a rounded square. */
  radius?: number;
  /** Fills the width at this height instead of drawing a square thumbnail. */
  bannerHeight?: number;
}

/** A meal's photo as a small picture. Tapping it opens the photo full screen. Draws nothing when there is none. */
export function MealPhoto({ mealId, uri, size = 46, radius = 12, bannerHeight }: Props) {
  const { c } = useTheme();
  const kept = useMealPhoto(mealId);
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState(false);
  const source = uri ?? kept;
  // A photo that cannot be loaded leaves no empty box behind.
  if (!source || missing) return null;

  const shape = bannerHeight ? { width: '100%' as const, height: bannerHeight } : { width: size, height: size };

  return (
    <>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel="Photo of this meal. Tap to enlarge"
        hitSlop={4}
        onPress={() => setOpen(true)}
        style={({ pressed }) => pressed && { opacity: 0.8 }}
      >
        <Image
          source={{ uri: source }}
          style={[shape, { borderRadius: radius, backgroundColor: c.surfaceAlt }]}
          resizeMode="cover"
          onError={() => setMissing(true)}
        />
      </Pressable>

      <PhotoViewer uri={source} visible={open} onClose={() => setOpen(false)} label="Photo of this meal" />
    </>
  );
}
