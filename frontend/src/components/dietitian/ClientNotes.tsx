import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { T } from '@/components/T';
import { Field, InlineError } from '@/components/ui';
import { useClientActions } from '@/hooks/dietitian';
import { useTheme } from '@/theme';

/** Long enough for a full history; the server may allow less and says so if it does. */
const MAX_LENGTH = 5000;

/**
 * The Notes tab of a client's page: a notepad only the dietitian can read. It saves when the
 * keyboard leaves the box, with the Save button, and when the tab or the page is left.
 */
export function ClientNotes({ clientId, name, notes }: { clientId: string; name: string; notes: string | null }) {
  const { c } = useTheme();
  const { saveNotes } = useClientActions();
  const { mutate } = saveNotes;
  const [text, setText] = useState(notes ?? '');
  /** What the server has. */
  const [saved, setSaved] = useState(notes ?? '');
  const dirty = text !== saved;

  function save() {
    if (!dirty || saveNotes.isPending) return;
    const sent = text;
    mutate({ clientId, notes: sent }, { onSuccess: () => setSaved(sent) });
  }

  // Leaving with something unsaved (another tab, or back) sends it on the way out.
  const onLeave = useRef<() => void>(() => {});
  useEffect(() => {
    onLeave.current = () => {
      if (text !== saved) mutate({ clientId, notes: text });
    };
  });
  useEffect(() => () => onLeave.current(), []);

  return (
    <>
      <View style={[styles.private, { backgroundColor: c.brandSoft }]}>
        <Ionicons name="lock-closed" size={16} color={c.brand} />
        <T v="small" color="brand" style={{ flex: 1 }}>
          Only you can see these notes. {name} never does.
        </T>
      </View>

      <Field
        value={text}
        onChangeText={setText}
        onBlur={save}
        multiline
        maxLength={MAX_LENGTH}
        placeholder={`Anything worth remembering about ${name}: medical history, allergies, likes and dislikes, what you agreed at the last session…`}
        accessibilityLabel={`Private notes about ${name}`}
        style={styles.input}
      />

      <View style={styles.status}>
        <Ionicons name={dirty ? 'ellipse-outline' : 'checkmark-circle'} size={16} color={dirty ? c.textFaint : c.brand} />
        <T v="caption" color="textMuted" style={{ flex: 1 }}>
          {saveNotes.isPending ? 'Saving…' : dirty ? 'Not saved yet' : text ? 'Saved' : 'Nothing written yet'}
        </T>
        <T v="caption" color="textFaint" num>
          {text.length}/{MAX_LENGTH}
        </T>
      </View>

      <InlineError error={saveNotes.error} />
      <Button title="Save notes" icon="save-outline" onPress={save} loading={saveNotes.isPending} disabled={!dirty} />
    </>
  );
}

const styles = StyleSheet.create({
  private: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12 },
  input: { minHeight: 220 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
