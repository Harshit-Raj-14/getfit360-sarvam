import React from 'react';
import { StyleSheet, View } from 'react-native';
import { T } from '@/components/T';
import { radius, useTheme } from '@/theme';

/** The day, in the middle of the page, above the first message of that day. */
export const DateChip = React.memo(function DateChip({ label }: { label: string }) {
  const { c } = useTheme();
  return (
    <View style={[styles.chip, { backgroundColor: c.surfaceAlt }]} accessibilityRole="header">
      <T v="caption" color="textMuted">
        {label}
      </T>
    </View>
  );
});

const styles = StyleSheet.create({
  chip: { alignSelf: 'center', paddingHorizontal: 12, height: 24, borderRadius: radius.pill, justifyContent: 'center', marginTop: 6, marginBottom: 12 },
});
