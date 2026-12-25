import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { COUNTRIES, countryOf, flagOf } from '@/lib/countries';
import { radius, useTheme } from '@/theme';
import { tap } from './Button';
import { Sheet } from './Sheet';
import { T } from './T';
import { Field } from './ui';

interface Props {
  /** ISO country code, or null when none is chosen yet. */
  value: string | null;
  onChange: (code: string) => void;
}

/** Shows the chosen country like a text box; tapping it opens a list to search and pick from. */
export function CountryPicker({ value, onChange }: Props) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const chosen = countryOf(value);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return COUNTRIES;
    // Names that start with what was typed come before names that only contain it.
    const starts = COUNTRIES.filter(x => x.name.toLowerCase().startsWith(q));
    return [...starts, ...COUNTRIES.filter(x => !starts.includes(x) && x.name.toLowerCase().includes(q))];
  }, [search]);

  function close() {
    setOpen(false);
    setSearch('');
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={chosen ? `Country: ${chosen.name}. Tap to change` : 'Choose your country'}
        onPress={() => {
          tap();
          setOpen(true);
        }}
        style={({ pressed }) => [styles.box, { backgroundColor: c.surface, borderColor: c.border, opacity: pressed ? 0.75 : 1 }]}
      >
        {chosen && <T style={styles.flag}>{flagOf(chosen.code)}</T>}
        <T style={{ flex: 1 }} color={chosen ? 'text' : 'textFaint'} numberOfLines={1}>
          {chosen?.name ?? 'Choose your country'}
        </T>
        <Ionicons name="chevron-down" size={18} color={c.textMuted} />
      </Pressable>

      <Sheet visible={open} onClose={close} title="Where do you live?" tall>
        <Field value={search} onChangeText={setSearch} placeholder="Search countries" autoCorrect={false} accessibilityLabel="Search countries" />
        <View>
          {matches.map(country => {
            const selected = country.code === value;
            return (
              <Pressable
                key={country.code}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => {
                  tap();
                  onChange(country.code);
                  close();
                }}
                style={({ pressed }) => [styles.row, { borderBottomColor: c.border, opacity: pressed ? 0.6 : 1 }]}
              >
                <T style={styles.flag}>{flagOf(country.code)}</T>
                <T style={{ flex: 1 }} v={selected ? 'strong' : 'body'}>
                  {country.name}
                </T>
                {selected && <Ionicons name="checkmark" size={20} color={c.brand} />}
              </Pressable>
            );
          })}
          {matches.length === 0 && (
            <T color="textMuted" center style={{ paddingVertical: 24 }}>
              No country matches “{search.trim()}”.
            </T>
          )}
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 55,
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingHorizontal: 16,
  },
  flag: { fontSize: 22, lineHeight: 28 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, borderBottomWidth: StyleSheet.hairlineWidth },
});
