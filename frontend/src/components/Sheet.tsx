import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, useTheme } from '@/theme';
import { T } from './T';

interface Props {
  visible: boolean;
  onClose: () => void;
  title: string;
  /** Always as tall as a sheet may be, rather than as tall as what is in it: for a list that is searched, so the sheet does not shrink and jump as the list gets shorter. */
  tall?: boolean;
  /** Kept below the scrolling part, always in view: for a sheet's own buttons. */
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/** A panel that comes up from the bottom over the current screen, for something to read and close. */
export function Sheet({ visible, onClose, title, tall, footer, children }: Props) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      {/* A panel is its own window, so it makes its own room for the keyboard: the panel sits
          on top of the keyboard instead of behind it. */}
      <KeyboardAvoidingView style={[styles.fill, { backgroundColor: c.scrim }]} behavior="padding">
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
          <View style={[styles.panel, tall && styles.tall, { backgroundColor: c.elevated, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
            <View style={styles.head}>
              <T v="h2" style={{ flex: 1 }}>
                {title}
              </T>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={12}
                onPress={onClose}
                style={[styles.close, { backgroundColor: c.surfaceAlt }]}
              >
                <Ionicons name="close" size={18} color={c.text} />
              </Pressable>
            </View>
            <ScrollView
              style={tall && styles.fill}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.body}
            >
              {children}
            </ScrollView>
            {footer && <View style={styles.footer}>{footer}</View>}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  panel: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '86%',
    alignSelf: 'center',
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: 20,
    paddingTop: 20,
  },
  tall: { height: '86%' },
  fill: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  close: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  body: { gap: 14, paddingBottom: 8 },
  footer: { gap: 12, paddingTop: 12 },
});
