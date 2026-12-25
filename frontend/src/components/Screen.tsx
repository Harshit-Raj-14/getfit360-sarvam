import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { type Edge, SafeAreaView } from 'react-native-safe-area-context';
import { space, useTheme } from '@/theme';
import { T } from './T';

interface Props {
  children: React.ReactNode;
  /** Shown in a top bar with a back / close button. Omit for tab screens. */
  title?: string;
  /** 'close' for modals, 'back' for pushed screens, 'none' for a top bar with no way back. */
  nav?: 'back' | 'close' | 'none';
  onNav?: () => void;
  right?: React.ReactNode;
  /** Pinned below the scroll area, e.g. the primary action. */
  footer?: React.ReactNode;
  scroll?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  edges?: Edge[];
  /** When this changes the page goes back to the top: for one screen that shows several steps. */
  scrollResetKey?: string | number;
  /**
   * For a page that is one continuous sheet, edge to edge (a feed): no space around or between
   * what is in it. It keeps the same page colour as every other screen; the page sets its own spacing.
   */
  flush?: boolean;
}

export function Screen({ children, title, nav, onNav, right, footer, scroll = true, onRefresh, refreshing, edges, scrollResetKey, flush }: Props) {
  const { c } = useTheme();
  const scroller = useRef<ScrollView>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ y: 0, animated: false });
  }, [scrollResetKey]);
  const hasBar = title !== undefined || nav !== undefined;

  const body = scroll ? (
    <ScrollView
      ref={scroller}
      contentContainerStyle={flush ? styles.flush : styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={
        onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={c.brand} /> : undefined
      }
    >
      <View style={[styles.column, !flush && styles.stack]}>{children}</View>
    </ScrollView>
  ) : (
    <View style={[styles.content, styles.column, styles.stack, { flex: 1 }]}>{children}</View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={edges ?? ['top', 'left', 'right', 'bottom']}>
      {/* Makes room for the keyboard on both kinds of phone. Android used to shrink the screen
          by itself, but an app drawn edge to edge (as this one is) no longer gets that, so
          without this the keyboard covers the bottom of the page and the button under it. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        {hasBar && (
          <View style={[styles.bar, styles.column]}>
            {nav === 'none' ? (
              // Keeps the title where it is on the other pages.
              <View style={styles.navButton} />
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={nav === 'close' ? 'Close' : 'Back'}
                hitSlop={12}
                onPress={onNav ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))}
                style={[styles.navButton, { backgroundColor: c.surfaceAlt }]}
              >
                <Ionicons name={nav === 'close' ? 'close' : 'chevron-back'} size={20} color={c.text} />
              </Pressable>
            )}
            <T v="strong" numberOfLines={1} style={styles.barTitle}>
              {title}
            </T>
            <View style={styles.barRight}>{right}</View>
          </View>
        )}
        {body}
        {footer && (
          <View style={[styles.footer, styles.column, { backgroundColor: c.bg, borderTopColor: c.border }]}>{footer}</View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** The space between a page's content and the edges of the screen. */
const GUTTER = 20;

/**
 * A tab's title, with room on its right for an action. Every tab draws it in the same place
 * and at the same height, whatever is beside it, so switching tabs does not move the title.
 * On a `flush` page, which has no padding of its own, pass `flush` and it makes the same room.
 */
export function PageTitle({ title, right, flush }: { title: string; right?: React.ReactNode; flush?: boolean }) {
  return (
    <View style={[styles.pageTitle, flush && styles.pageTitleFlush]}>
      <T v="title" numberOfLines={1} accessibilityRole="header" style={{ flex: 1 }}>
        {title}
      </T>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  // Keeps the layout phone-shaped on tablets and the web.
  column: { width: '100%', maxWidth: 560, alignSelf: 'center' },
  content: { padding: GUTTER, paddingBottom: space.xxl },
  // As tall as a round button (38), so a page with one beside its title is laid out like a page without.
  pageTitle: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 38, marginTop: 4 },
  pageTitleFlush: { paddingHorizontal: GUTTER, paddingTop: GUTTER },
  flush: { paddingBottom: space.xxl },
  stack: { gap: space.lg },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 10, gap: 12 },
  navButton: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  barTitle: { flex: 1, textAlign: 'center' },
  barRight: { minWidth: 38, alignItems: 'flex-end' },
  footer: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, borderTopWidth: StyleSheet.hairlineWidth, gap: 8 },
});
