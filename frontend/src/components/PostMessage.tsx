import React from 'react';
import { View } from 'react-native';
import { T } from './T';
import { Field } from './ui';

/** A community message is a line or two, not an essay. The server enforces the same limit. */
export const MAX_POST_MESSAGE = 200;

/** The optional few words that go with a community post, with a count of what is left. */
export function PostMessage({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  return (
    <View style={{ gap: 4 }}>
      <Field
        placeholder="Say something about it (optional)"
        value={value}
        onChangeText={onChange}
        maxLength={MAX_POST_MESSAGE}
        multiline
        style={{ minHeight: 64 }}
      />
      <T v="caption" color="textFaint" num style={{ alignSelf: 'flex-end' }}>
        {value.length}/{MAX_POST_MESSAGE}
      </T>
    </View>
  );
}
