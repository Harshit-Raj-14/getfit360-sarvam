import React from 'react';
import { StyleSheet, View } from 'react-native';
import { T } from '@/components/T';
import { useTheme } from '@/theme';

/** A person's initial in a circle. */
export function Avatar({ name, size = 42 }: { name: string; size?: number }) {
  const { c } = useTheme();
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: c.brandSoft }]}>
      <T v={size >= 40 ? 'strong' : 'label'} color="brand">
        {name.trim().charAt(0).toUpperCase() || '?'}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { alignItems: 'center', justifyContent: 'center' },
});
