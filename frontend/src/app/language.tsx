import React from 'react';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Choice } from '@/components/ui';
import { LANGUAGES, setLanguage, useLanguage } from '@/i18n';

/** Which language the app is shown in. It changes at once, so what was chosen can be seen. */
export default function LanguageScreen() {
  const current = useLanguage();
  return (
    <Screen nav="back" title="Language">
      {LANGUAGES.map(l => (
        <Choice key={l.code} title={l.name} subtitle={l.code === 'en-IN' ? undefined : l.english} selected={l.code === current} onPress={() => setLanguage(l.code)} />
      ))}
      <T v="caption" color="textMuted">
        The main screens are translated with Sarvam. The rest of the app is in English for now. You can speak a meal in any of these languages, whichever you choose here.
      </T>
    </Screen>
  );
}
