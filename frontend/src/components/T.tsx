import React from 'react';
import { StyleSheet, Text, type TextProps, type TextStyle } from 'react-native';
import { type Language, translate, useLanguage } from '@/i18n';
import { type ColorName, fontFor, useTheme } from '@/theme';

const VARIANTS = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '700', letterSpacing: -0.6 },
  title: { fontSize: 26, lineHeight: 32, fontWeight: '700', letterSpacing: -0.4 },
  h2: { fontSize: 19, lineHeight: 25, fontWeight: '600', letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 23, fontWeight: '400' },
  strong: { fontSize: 16, lineHeight: 23, fontWeight: '600' },
  small: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  label: { fontSize: 13, lineHeight: 17, fontWeight: '600' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
} satisfies Record<string, TextStyle>;

interface Props extends TextProps {
  v?: keyof typeof VARIANTS;
  color?: ColorName;
  center?: boolean;
  /** Fixed-width digits, for numbers that change or line up in columns. */
  num?: boolean;
}

/** What is written inside, in the user's language. Text made of parts ("of ", 5, " ml") is looked up as one. */
function inLanguage(language: Language, children: React.ReactNode): React.ReactNode {
  if (typeof children === 'string') return translate(language, children);
  if (!Array.isArray(children)) return children;
  if (children.every(child => typeof child === 'string' || typeof child === 'number')) return translate(language, children.join(''));
  // Mapped by React, so the parts keep their places without needing keys.
  return React.Children.map(children, child => (typeof child === 'string' ? translate(language, child) : child));
}

export function T({ v = 'body', color = 'text', center, num, style, children, ...rest }: Props) {
  const language = useLanguage();
  const { c } = useTheme();
  // The face follows the weight the text ends up with, its variant's or one set on it.
  const own = StyleSheet.flatten(style);
  const face = own?.fontFamily ? null : fontFor(own?.fontWeight ?? VARIANTS[v].fontWeight);
  return (
    <Text
      // Android's default way of breaking lines can measure a label narrower than it then draws
      // it, and the last word goes missing. The simple way measures and draws alike. The real
      // fix is the app's own font (see fontFor in the theme); this is a second guard.
      textBreakStrategy="simple"
      {...rest}
      style={[
        VARIANTS[v],
        { color: c[color] },
        center && { textAlign: 'center' },
        num && { fontVariant: ['tabular-nums'] },
        style,
        face,
      ]}
    >
      {language === 'en-IN' ? children : inLanguage(language, children)}
    </Text>
  );
}
