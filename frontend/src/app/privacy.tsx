import React from 'react';
import { Linking, View } from 'react-native';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Loading } from '@/components/ui';
import { usePrivacyPolicy } from '@/hooks/queries';
import { API_URL } from '@/lib/config';

/** The same policy as a web page, on the server the app talks to. */
const POLICY_URL = /^https?:\/\//.test(API_URL) ? `${API_URL.replace(/\/api\/v1$/, '')}/privacy` : null;

// Shown when the full text cannot be fetched: the points that matter most, kept in the app.
const IN_SHORT = [
  'Your meals, weight, water, activity and goals are stored in your account so the app can show your day and your progress.',
  'Steps are read only if you turn on step counting, from the step counter built into your phone (or Health Connect, on Android phones where that cannot be used). They are used only to estimate the calories you burn walking. No other health data is read.',
  'Your location is used only while you track a run, to draw its route and measure distance and pace.',
  'Your information is never sold and never used for advertising.',
  'You can turn step counting off or remove a permission at any time, and ask for your data to be erased.',
];

/**
 * The privacy policy. Reached from the menu, from the step-counting card, and from the
 * "privacy policy" link on Health Connect's permission screen (plugins/withHealthPrivacyLink.js),
 * so it has to open for someone who is not signed in too.
 */
export default function Privacy() {
  const policy = usePrivacyPolicy();

  return (
    <Screen nav="back" title="Privacy policy">
      {policy.isPending ? (
        <Loading shape="text" />
      ) : policy.data ? (
        <>
          <View style={{ gap: 2 }}>
            <T v="title">How GetFit 360 uses your information</T>
            <T v="small" color="textMuted">
              {policy.data.operator} · Last updated {policy.data.updated}
            </T>
          </View>
          {policy.data.sections.map(section => (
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
          <T v="title">How GetFit 360 uses your information</T>
          <Card style={{ gap: 10 }}>
            {IN_SHORT.map(text => (
              <Point key={text} text={text} />
            ))}
          </Card>
          <T v="small" color="textMuted">
            The full policy could not be loaded just now.
          </T>
          <Button title="Try again" variant="secondary" onPress={() => policy.refetch()} loading={policy.isRefetching} />
        </>
      )}
      {POLICY_URL && <Button title="Open in the browser" variant="ghost" small onPress={() => Linking.openURL(POLICY_URL).catch(() => {})} />}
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
