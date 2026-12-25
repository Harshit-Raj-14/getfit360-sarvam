import { MaterialCommunityIcons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, tap } from './Button';
import { Sheet } from './Sheet';
import { T } from './T';
import { Field } from './ui';
import { useTheme } from '@/theme';

/** The server takes cooking instructions up to this long. */
const MAX_INSTRUCTIONS = 1000;

/** Ways of cooking a dietitian asks for most, to start the instructions from. */
const STARTERS = ['Use 1 tsp oil only', 'Steam or boil, do not fry', 'No added sugar', 'Less salt', 'Grill or bake instead of frying', 'Soak overnight first'];

interface Props {
  /** The food the instructions are for. */
  food: string;
  instructions?: string | null;
  /** When set, the instructions can be written or changed here; null takes them off. */
  onChange?: (instructions: string | null) => void;
  /** The plan is from the reader's dietitian, so the instructions are hers. */
  fromDietitian?: boolean;
}

/**
 * The small chef's hat on a planned food. How to cook the food is not written on the page:
 * a tap on the hat brings it up. Where the plan can be changed, the hat is always there (faint
 * until something is written) and opens the instructions to write.
 */
export function CookingNote({ food, instructions, onChange, fromDietitian }: Props) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const has = !!instructions?.trim();
  if (!has && !onChange) return null;

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={onChange ? (has ? `Change the cooking instructions for ${food}` : `Add cooking instructions for ${food}`) : `Cooking instructions for ${food}`}
        hitSlop={10}
        onPress={() => {
          tap();
          setOpen(true);
        }}
        style={({ pressed }) => [styles.hat, { backgroundColor: has ? c.gradeCSoft : c.surfaceAlt }, pressed && { opacity: 0.6 }]}
      >
        <MaterialCommunityIcons name="chef-hat" size={16} color={has ? c.gradeC : c.textFaint} />
      </Pressable>
      {/* Only there while open, so writing starts from the instructions as they are now. */}
      {open &&
        (onChange ? (
          <Writer food={food} instructions={instructions ?? ''} onChange={onChange} onClose={() => setOpen(false)} />
        ) : (
          <Sheet visible onClose={() => setOpen(false)} title="Cooking instructions">
            <View style={styles.head}>
              <View style={[styles.hatBig, { backgroundColor: c.gradeCSoft }]}>
                <MaterialCommunityIcons name="chef-hat" size={22} color={c.gradeC} />
              </View>
              <View style={{ flex: 1 }}>
                <T v="strong">{food}</T>
                <T v="caption" color="textMuted">
                  {fromDietitian ? 'How your dietitian wants it made' : 'How to make it'}
                </T>
              </View>
            </View>
            <T style={styles.words}>{instructions?.trim()}</T>
            <Button title="Got it" variant="secondary" onPress={() => setOpen(false)} />
          </Sheet>
        ))}
    </>
  );
}

function Writer({ food, instructions, onChange, onClose }: { food: string; instructions: string; onChange: (instructions: string | null) => void; onClose: () => void }) {
  const { c } = useTheme();
  const [text, setText] = useState(instructions);
  const had = instructions.trim().length > 0;

  function save(next: string) {
    onChange(next.trim() || null);
    onClose();
  }

  return (
    <Sheet visible onClose={onClose} title="Cooking instructions">
      <T v="small" color="textMuted">
        How should {food} be cooked or prepared? It stays behind the small chef&apos;s hat on the food, and comes up when it is tapped.
      </T>
      <Field
        value={text}
        onChangeText={setText}
        placeholder="e.g. Cook in 1 tsp of ghee, no cream. Add the salt at the end."
        multiline
        numberOfLines={4}
        maxLength={MAX_INSTRUCTIONS}
        autoFocus
        style={styles.box}
        accessibilityLabel={`Cooking instructions for ${food}`}
      />
      <View style={styles.starters}>
        {STARTERS.map(starter => (
          <Pressable
            key={starter}
            accessibilityRole="button"
            accessibilityLabel={`Add: ${starter}`}
            onPress={() => {
              tap();
              setText(now => (now.trim() ? `${now.trim().replace(/[.]$/, '')}. ${starter}.` : `${starter}.`));
            }}
            style={({ pressed }) => [styles.starter, { backgroundColor: c.brandSoft }, pressed && { opacity: 0.7 }]}
          >
            <T v="caption" color="brand">
              {starter}
            </T>
          </Pressable>
        ))}
      </View>
      <Button title="Save instructions" onPress={() => save(text)} />
      {had && <Button title="Remove instructions" variant="secondary" onPress={() => save('')} />}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  hat: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  hatBig: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  words: { fontSize: 17, lineHeight: 25 },
  box: { minHeight: 104, textAlignVertical: 'top' },
  starters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  starter: { height: 30, paddingHorizontal: 12, borderRadius: 15, justifyContent: 'center' },
});
