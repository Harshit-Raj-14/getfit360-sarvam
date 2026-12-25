import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DietPreference, MealItem } from '@/api/types';
import { DIET_NAMES } from '@/lib/diet';
import type { FoodWarning, WarningKind } from '@/lib/health';
import { type ColorName, radius, useTheme } from '@/theme';
import { Button } from './Button';
import { DietMark } from './DietMark';
import { T } from './T';

interface Props {
  visible: boolean;
  /** What to warn about, most serious first (lib/health mealWarnings). */
  warnings: FoodWarning[];
  diet: DietPreference;
  /** The user is happy with the meal as it is: the warning closes and the foods stay. */
  onKeep: () => void;
  /** The foods warned about are taken out of the meal. */
  onRemove: () => void;
}

const TONE: Record<WarningKind, { color: ColorName; soft: ColorName }> = {
  allergy: { color: 'danger', soft: 'dangerSoft' },
  diet: { color: 'nonVegMark', soft: 'nonVegSoft' },
  health: { color: 'gradeD', soft: 'gradeDSoft' },
};

/**
 * "Oops": food in a meal that may not suit the user, shown before it is logged: an allergen
 * they told us about, food that does not fit their diet, or food that does not suit a high
 * health level. The AI or a pack can be wrong, so the user decides: they are asked to check
 * with the chef or the pack, and closing keeps the meal as it is.
 */
export function MealWarning({ visible, warnings, diet, onKeep, onRemove }: Props) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  if (!warnings.length) return null;

  const lead = warnings[0];
  const has = (kind: WarningKind) => warnings.some(w => w.kind === kind);
  const tone = TONE[lead.kind];
  // One row per food, with every reason it was flagged.
  const foods = [...new Map(warnings.map(w => [w.item, warnings.filter(x => x.item === w.item)])).entries()];
  const one = foods.length === 1;
  const levels = [...new Set(warnings.filter(w => w.forLevel).map(w => w.forLevel!))];
  const dietFromAi = warnings.some(w => w.kind === 'diet' && w.item.dietConfidence != null);
  const dietFromPack = warnings.some(w => w.kind === 'diet' && w.item.dietConfidence == null);

  const title = lead.kind === 'allergy' ? 'Oops! Possible allergy' : lead.kind === 'diet' ? 'Oops! Hold on a second' : 'Oops! Go easy on this';
  const subtitle =
    lead.kind === 'allergy'
      ? `${one ? 'This may contain' : 'Some of this may contain'} something you are allergic to.`
      : lead.kind === 'diet'
        ? `${one ? 'This may not be' : 'Some of this may not be'} ${DIET_NAMES[diet]}, as your diet is.`
        : `${one ? 'This may not suit' : 'Some of this may not suit'} your ${levels.join(' and ')}.`;

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onKeep}>
      <View style={[styles.backdrop, { backgroundColor: c.scrim }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onKeep} accessibilityLabel="Close and keep the meal" />
        <View style={[styles.panel, { backgroundColor: c.surface, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close and keep the meal"
            hitSlop={12}
            onPress={onKeep}
            style={[styles.close, { backgroundColor: c.surfaceAlt }]}
          >
            <Ionicons name="close" size={18} color={c.text} />
          </Pressable>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            <View style={[styles.hero, { backgroundColor: c[tone.soft] }]}>
              {lead.kind === 'diet' ? (
                <DietMark type={lead.item.dietType!} size={44} />
              ) : (
                <Ionicons name={lead.kind === 'allergy' ? 'hand-left' : 'pulse'} size={44} color={c[tone.color]} />
              )}
              <View style={[styles.badge, { backgroundColor: c[tone.color], borderColor: c.surface }]}>
                <Ionicons name="alert" size={16} color="#FFFFFF" />
              </View>
            </View>

            <View style={{ gap: 6 }}>
              <T v="title" center>
                {title}
              </T>
              <T color="textMuted" center>
                {subtitle}
              </T>
            </View>

            <View style={[styles.list, { borderColor: c.border }]}>
              {foods.map(([item, reasons], i) => (
                <View key={`${item.name}${i}`} style={[styles.item, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
                  <View style={{ gap: 2 }}>
                    <T v="strong" numberOfLines={2}>
                      {item.name}
                    </T>
                    {sourceOf(item) && (
                      <T v="caption" color="textMuted">
                        {sourceOf(item)}
                      </T>
                    )}
                  </View>
                  <View style={styles.chips}>
                    {reasons.map(w => (
                      <View key={w.key} style={[styles.chip, { backgroundColor: c[TONE[w.kind].soft] }]}>
                        {w.kind === 'diet' ? (
                          <DietMark type={item.dietType!} size={11} />
                        ) : (
                          <Ionicons name={w.kind === 'allergy' ? 'hand-left-outline' : 'pulse-outline'} size={12} color={c[TONE[w.kind].color]} />
                        )}
                        <T v="caption" style={{ color: c[TONE[w.kind].color] }}>
                          {w.words}
                        </T>
                      </View>
                    ))}
                  </View>
                </View>
              ))}
            </View>

            <View style={[styles.advice, { backgroundColor: c.surfaceAlt }]}>
              <Ionicons name="restaurant-outline" size={20} color={c.textMuted} />
              <View style={{ flex: 1, gap: 6 }}>
                {has('allergy') && (
                  <T v="small">
                    Allergens can hide in sauces, gravies, batter and garnish. Please check with the chef, or read the ingredients on the pack, before you eat it.
                  </T>
                )}
                {dietFromAi && (
                  <T v="small">
                    We may have got this wrong, as some dishes look alike. If you are not sure, please check with the chef or the shop before you eat it.
                  </T>
                )}
                {dietFromPack && <T v="small">Look for the brown mark on the pack before you eat it: a brown square means non-vegetarian or egg.</T>}
                {has('health') && (
                  <T v="small">
                    With {levels.join(' and ')}, a smaller portion may be wiser. Follow your doctor&apos;s advice, and continue if you think it is fine.
                  </T>
                )}
              </View>
            </View>

            <View style={{ gap: 10 }}>
              <Button title={one ? 'Remove it from the meal' : 'Remove these from the meal'} icon="trash-outline" variant="danger" onPress={onRemove} />
              <Button title="It's fine, keep it" variant="secondary" onPress={onKeep} />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** Where what is said of a food comes from. Nothing is said of a food read by AI. */
function sourceOf(item: MealItem): string | null {
  if (item.dietConfidence != null) return null;
  return item.foodId ? 'From the pack or our food list' : 'From the numbers of this food';
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  panel: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '90%',
    alignSelf: 'center',
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: 20,
    paddingTop: 20,
  },
  close: { position: 'absolute', top: 16, right: 16, zIndex: 1, width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  body: { gap: 18, paddingTop: 8, paddingBottom: 8 },
  hero: { alignSelf: 'center', width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', right: 2, bottom: 2, width: 30, height: 30, borderRadius: 15, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  list: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md },
  item: { gap: 8, paddingHorizontal: 14, paddingVertical: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  advice: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: radius.md },
});
