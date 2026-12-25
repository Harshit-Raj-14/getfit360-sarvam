import React from 'react';
import { Linking, View } from 'react-native';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Loading } from '@/components/ui';
import { useTerms } from '@/hooks/queries';
import { API_URL } from '@/lib/config';

/** The same terms as a web page, on the server the app talks to. */
const TERMS_URL = /^https?:\/\//.test(API_URL) ? `${API_URL.replace(/\/api\/v1$/, '')}/terms` : null;

/** The terms and conditions, the ones agreed to at the end of onboarding. Open to everyone, like the privacy policy. */
export default function Terms() {
  const terms = useTerms();

  return (
    <Screen nav="back" title="Terms and Conditions">
      {terms.isPending ? (
        <Loading shape="text" />
      ) : terms.data ? (
        <>
          <View style={{ gap: 2 }}>
            <T v="title">Terms and Conditions</T>
            <T v="small" color="textMuted">
              {terms.data.operator} · Last updated {terms.data.updated}
            </T>
          </View>
          <Card style={{ gap: 10 }}>
            <T v="strong">In short</T>
            {terms.data.inShort.map(text => (
              <Point key={text} text={text} />
            ))}
          </Card>
          {terms.data.sections.map(section => (
            <View key={section.title} style={{ gap: 8 }}>
              <T v="h2">{section.title}</T>
              {section.paragraphs.map(text => (
                <T key={text}>{text}</T>
              ))}
              {section.points?.map(text => <Point key={text} text={text} />)}
            </View>
          ))}
        </>
      ) : (
        <>
          <T v="title">Terms and Conditions</T>
          <T v="small" color="textMuted">
            The terms could not be loaded just now.
          </T>
          <Button title="Try again" variant="secondary" onPress={() => terms.refetch()} loading={terms.isRefetching} />
        </>
      )}
      {TERMS_URL && <Button title="Open in the browser" variant="ghost" small onPress={() => Linking.openURL(TERMS_URL).catch(() => {})} />}
    </Screen>
  );
}

function Point({ text }: { text: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <T color="textMuted">•</T>
      <T style={{ flex: 1 }}>{text}</T>
    </View>
  );
}
