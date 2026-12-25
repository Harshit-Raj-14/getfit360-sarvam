import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Image, LayoutAnimation, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { Food } from '@/api/types';
import { AddFoodPhoto } from '@/components/AddFoodPhoto';
import { useAuth } from '@/auth/AuthContext';
import { Button, tap } from '@/components/Button';
import { DietMark } from '@/components/DietMark';
import { LevelMeter } from '@/components/LevelMeter';
import { RatingGuide } from '@/components/RatingGuide';
import { ScoreDial, ScorePill } from '@/components/Score';
import { ZoomableImage } from '@/components/PhotoViewer';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, ErrorState, Loading, Segmented } from '@/components/ui';
import { useCurrentGoal, useFoodRating, useLatestWeightKg, useToggleFavorite } from '@/hooks/queries';
import { DIET_TYPE_LABELS } from '@/lib/diet';
import { ALLERGEN_LABELS } from '@/lib/health';
import { draftStore } from '@/lib/draft';
import { foodLabel, foodToItem } from '@/lib/nutrition';
import {
  type Basis,
  CATEGORIES,
  dailyTargets,
  GRADE_COLOR,
  GRADE_SOFT,
  type Insight,
  PROCESSING,
  readFood,
  servingFacts,
  TONE_COLOR,
  TONE_SOFT,
  VERDICTS,
} from '@/lib/ratingView';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { radius, useTheme } from '@/theme';

const INGREDIENT_LINES = 3;
/** About what fits in those lines on a phone; a shorter list is shown whole, with nothing to expand. */
const LONG_INGREDIENTS = 120;

/** Rows open and close with a short ease where the platform can animate layout. */
/**
 * Ingredient lists are often copied from the pack in capitals, which is hard to read. Those
 * are shown as ordinary sentences; additive codes (E330, INS 330) keep their capitals.
 * A list that already has small letters is left as it is.
 */
function sentenceCase(text: string): string {
  const letters = text.replace(/[^a-zA-Z]/g, '');
  const capitals = letters.replace(/[^A-Z]/g, '').length;
  if (letters.length === 0 || capitals / letters.length < 0.6) return text;
  return text
    .toLowerCase()
    .replace(/(^|[.!?]\s+)([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/\be(\d{3,4}[a-z]?)\b/g, 'E$1')
    .replace(/\bins\b/g, 'INS');
}

function easeLayout() {
  if (Platform.OS !== 'web') LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
}

/** One food's health rating: the score, what is behind it nutrient by nutrient, and better picks. */
/** The first two sites a product was found on, as plain names: "bigbasket.com, amazon.in". */
function sitesOf(sources: string[]): string {
  const sites = sources.map(s => s.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]).filter(Boolean);
  return [...new Set(sites)].slice(0, 2).join(', ');
}

export default function FoodRating() {
  const { c } = useTheme();
  // `picking` is set when the page was opened from a meal being put together: the food is
  // added there, so this page does not offer to start another meal.
  // `from` is "pick" when the page was opened from the meal or snack of the day.
  const { id, picking, from } = useLocalSearchParams<{ id: string; picking?: string; from?: string }>();
  const page = useFoodRating(id);
  const goal = useCurrentGoal();
  const weightKg = useLatestWeightKg();
  const toggleFavorite = useToggleFavorite();
  const [basis, setBasis] = useState<Basis>('per100');
  const [open, setOpen] = useState<string | null>(null);
  const [guide, setGuide] = useState(false);
  const [allIngredients, setAllIngredients] = useState(false);
  const [table, setTable] = useState(false);
  const allergies = useAuth().profile?.allergies ?? [];

  if (page.isPending || page.isError) {
    return (
      <Screen nav="back" title="Rating">
        {page.isPending ? <Loading shape="detail" /> : <ErrorState error={page.error} onRetry={() => page.refetch()} />}
      </Screen>
    );
  }

  const { food: f, alternatives } = page.data;
  const rating = f.rating;
  const verdict = rating && VERDICTS[rating.grade];
  // How processed it is: beside the score, never part of it.
  const processing = f.novaGroup ? PROCESSING[f.novaGroup] : undefined;
  const shelf = f.category ? CATEGORIES[f.category] : null;
  // The pack's allergens the user is allergic to.
  const mine = (f.allergens ?? []).filter(a => allergies.includes(a));
  const targets = dailyTargets(goal.data);
  // A pack stored per 100 g is judged, serving by serving, on what people really eat of it:
  // the same food, scaled to its typical serving.
  const typical = f.typicalServing && f.servingGrams ? f.typicalServing : null;
  const share = typical ? typical.amount / f.servingGrams! : 1;
  const part = (value: number | null | undefined) => (value == null ? value : value * share);
  const eaten = typical
    ? {
        ...f,
        servingGrams: typical.amount,
        caloriesKcal: f.caloriesKcal * share,
        proteinG: f.proteinG * share,
        carbsG: f.carbsG * share,
        fatG: f.fatG * share,
        sugarG: part(f.sugarG),
        fiberG: part(f.fiberG),
        sodiumMg: part(f.sodiumMg),
        saturatedFatG: part(f.saturatedFatG),
      }
    : f;
  const reading = readFood(eaten, basis, targets);
  const facts = servingFacts(eaten, weightKg, targets);
  const favorite = toggleFavorite.isPending ? toggleFavorite.variables.favorite : !!f.isFavorite;
  const per100Label = f.isBeverage ? 'Per 100 ml' : 'Per 100 g';
  // A food stored per 100 g has nothing else to switch to.
  const hasServing = !!eaten.servingGrams && eaten.servingGrams !== 100;

  function toggle(key: string) {
    tap();
    easeLayout();
    setOpen(current => (current === key ? null : key));
  }

  function addToMeal() {
    draftStore.start({ inputMethod: 'manual', items: [foodToItem(f)] });
    router.push('/log/review');
  }

  // A product rated Poor or Very poor (orange or red) shows what to buy instead straight
  // under its score; for the rest the better picks sit at the end of the page.
  const swapFirst = rating?.grade === 'D' || rating?.grade === 'E';
  const picks = alternatives.length > 0 && shelf && (
    <View style={{ gap: 8 }}>
      <View>
        <T v="h2">{swapFirst ? 'Swap it for something better' : rating ? 'Better rated picks' : 'Top rated picks'} ✨</T>
        <T v="small" color="textMuted">
          From {shelf.label.toLowerCase()}
        </T>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.picksScroll} contentContainerStyle={styles.picks}>
        {alternatives.map(pick => (
          <Pick key={pick.id} food={pick} emoji={shelf.emoji} picking={picking} gain={rating && pick.rating ? pick.rating.score - rating.score : null} />
        ))}
      </ScrollView>
    </View>
  );

  const section = (title: string, emoji: string, insights: Insight[]) =>
    insights.length > 0 && (
      <View style={{ gap: 8 }}>
        <T v="h2">
          {title} {emoji}
        </T>
        <Card padded={false}>
          {insights.map((insight, i) => (
            <InsightRow key={insight.key} insight={insight} first={i === 0} open={open === insight.key} onPress={() => toggle(insight.key)} />
          ))}
        </Card>
      </View>
    );

  return (
    <Screen
      nav="back"
      title="Rating"
      right={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={favorite ? 'Remove from favourites' : 'Add to favourites'}
          hitSlop={10}
          onPress={() => {
            tap();
            toggleFavorite.mutate(
              { id: f.id, favorite: !favorite },
              { onSuccess: () => toast(favorite ? 'Removed from favourites' : 'Added to favourites') },
            );
          }}
          style={[styles.heart, { backgroundColor: c.surfaceAlt }]}
        >
          <Ionicons name={favorite ? 'heart' : 'heart-outline'} size={20} color={favorite ? c.danger : c.text} />
        </Pressable>
      }
      footer={picking ? undefined : <Button title="Add to a meal" icon="add" onPress={addToMeal} />}
    >
      <Card style={styles.product}>
        {f.imageUrl ? (
          <ZoomableImage
            uri={f.imageUrl}
            style={[styles.photo, { backgroundColor: c.surfaceAlt }]}
            resizeMode={f.barcode ? 'contain' : 'cover'}
            label={f.name}
          />
        ) : (
          <View style={[styles.photo, styles.centered, { backgroundColor: shelf ? c[shelf.tint] : c.brandSoft }]}>
            {shelf ? <T style={styles.photoEmoji}>{shelf.emoji}</T> : <Ionicons name={f.isBeverage ? 'cafe-outline' : 'restaurant-outline'} size={30} color={c.brand} />}
          </View>
        )}
        <View style={{ flex: 1, gap: 4 }}>
          {(shelf || f.dietType) && (
            <View style={styles.chipRow}>
              {/* The pack's green or brown mark, when it is on record. */}
              {f.dietType && (
                <View
                  style={[styles.chip, styles.dietChip, { backgroundColor: f.dietType === 'veg' || f.dietType === 'vegan' ? c.brandSoft : c.nonVegSoft }]}
                >
                  <DietMark type={f.dietType} size={13} />
                  <T v="caption" style={{ color: f.dietType === 'veg' || f.dietType === 'vegan' ? c.vegMark : c.nonVegMark }}>
                    {DIET_TYPE_LABELS[f.dietType]}
                  </T>
                </View>
              )}
              {shelf && (
                <View style={[styles.chip, { backgroundColor: c.surfaceAlt }]}>
                  <T v="caption" color="textMuted">
                    {shelf.label}
                  </T>
                </View>
              )}
            </View>
          )}
          {f.brand && (
            <T v="small" color="textMuted">
              {f.brand}
            </T>
          )}
          <T v="h2">{f.name}</T>
          {/* The pack's allergens, "may contain" included; the user's own allergies stand out. */}
          {!!f.allergens?.length && (
            <View style={styles.allergens}>
              {mine.length > 0 && <Ionicons name="hand-left" size={13} color={c.danger} />}
              <T v="caption" color="textMuted" style={{ flexShrink: 1 }}>
                Contains:{' '}
                {f.allergens.map((a, i) => (
                  <T key={a} v="caption" style={mine.includes(a) ? { color: c.danger, fontWeight: '700' } : undefined}>
                    {i > 0 ? ', ' : ''}
                    {ALLERGEN_LABELS[a]}
                  </T>
                ))}
              </T>
            </View>
          )}
          {f.imageUrl && f.imageCredit && (
            <Pressable accessibilityRole="link" onPress={() => Linking.openURL(f.imageCredit!)} hitSlop={6}>
              <T v="caption" color="textFaint">
                Photo: {f.imageCredit.includes('openfoodfacts') ? 'Open Food Facts' : 'Wikimedia Commons'}
              </T>
            </Pressable>
          )}
        </View>
      </Card>

      {/* Found by the AI on the web for its barcode: said plainly, with where it was read. */}
      {!!f.aiSources?.length && (
        <View style={[styles.webNote, { backgroundColor: c.surfaceAlt }]}>
          <Ionicons name="globe-outline" size={18} color={c.textMuted} />
          <T v="small" color="textMuted" style={{ flex: 1 }}>
            Found on the web by our AI{sitesOf(f.aiSources) ? ` (${sitesOf(f.aiSources)})` : ''}. The numbers are from the label shown there, so
            check them against your pack. A photo of the pack helps us confirm it.
          </T>
        </View>
      )}

      {/* No photo yet: anyone can send one in. */}
      {!f.imageUrl && f.source === 'system' && <AddFoodPhoto food={f} pending={page.data?.photoPending} />}

      {f.typicalServing && f.servingGrams ? (
        <View style={[styles.typical, { backgroundColor: c.surface }]}>
          <Ionicons name="restaurant-outline" size={18} color={c.brand} />
          <T v="small" style={{ flex: 1 }}>
            <T v="label">Typical serving: </T>
            {f.typicalServing.label} ({f.typicalServing.amount} {f.typicalServing.unit}), about{' '}
            <T v="label" num>
              {fmt((f.caloriesKcal / f.servingGrams) * f.typicalServing.amount)} kcal
            </T>
          </T>
        </View>
      ) : null}

      {rating && verdict ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Rated ${rating.approximate ? 'about ' : ''}${rating.score.toFixed(1)} out of 5, ${verdict.word}. How the rating works`}
          onPress={() => setGuide(true)}
          style={[styles.score, { backgroundColor: c[GRADE_SOFT[rating.grade]] }]}
        >
          <ScoreDial rating={rating} />
          <View style={styles.badges}>
            <View style={[styles.verdict, { backgroundColor: c.surface }]}>
              <T style={styles.verdictEmoji}>{verdict.emoji}</T>
              <T v="strong" style={{ color: c[GRADE_COLOR[rating.grade]] }}>
                {verdict.word}
              </T>
            </View>
            {processing && (
              <View
                accessibilityLabel={`Processing: ${processing.value}`}
                style={[styles.verdict, { backgroundColor: c.surface }]}
              >
                <Ionicons name="construct-outline" size={15} color={c[TONE_COLOR[processing.tone]]} />
                <T v="label" style={{ color: c[TONE_COLOR[processing.tone]] }}>
                  {processing.value}
                </T>
              </View>
            )}
          </View>
          <T center>{verdict.line}</T>
          <View style={styles.how}>
            <T v="caption" color="textMuted" style={{ flexShrink: 1 }}>
              {rating.approximate
                ? `Nutri-Score ${rating.grade}, approximate. It is made for packaged foods; a dish depends on its recipe.`
                : `Nutri-Score ${rating.grade}, worked out from its nutrients`}
            </T>
            <Ionicons name="information-circle-outline" size={15} color={c.textMuted} />
          </View>
        </Pressable>
      ) : (
        <Card style={{ gap: 6, alignItems: 'center' }}>
          <T style={styles.verdictEmoji}>🤷</T>
          <T v="strong" center>
            Not enough to go on
          </T>
          <T v="small" color="textMuted" center>
            A rating needs the weight, saturated fat, sugar and salt of a food. We would rather show nothing than guess.
          </T>
        </Card>
      )}

      {swapFirst && picks}

      {hasServing && (
        <Segmented
          value={basis}
          onChange={setBasis}
          options={[
            { value: 'per100', label: per100Label },
            { value: 'serving', label: `Per serving (${fmt(eaten.servingGrams)} ${f.isBeverage ? 'ml' : 'g'})` },
          ]}
        />
      )}

      {section('Watch out', '😯', reading.concern)}
      {section('Okay in moderation', '🙂', reading.moderate)}
      {section('The good stuff', '😋', reading.good)}

      {/* Left out for the picks of the day: there the page is a recommendation, and the walking-it-off sums read as a warning. */}
      {facts.length > 0 && from !== 'pick' && (
        <View style={{ gap: 8 }}>
          <T v="h2">One serving, in real life</T>
          {typical && (
            <T v="caption" color="textMuted">
              For a typical serving: {typical.label} ({typical.amount} {typical.unit}).
            </T>
          )}
          <Card style={{ gap: 12 }}>
            {facts.map(fact => (
              <View key={fact.emoji} style={styles.fact}>
                <T style={styles.factEmoji}>{fact.emoji}</T>
                <T style={{ flex: 1 }}>{fact.text}</T>
              </View>
            ))}
            <T v="caption" color="textFaint">
              One serving is {f.servingQty} {f.servingUnit}
              {f.servingGrams ? `, ${fmt(f.servingGrams)} ${f.isBeverage ? 'ml' : 'g'}` : ''}.
            </T>
          </Card>
        </View>
      )}

      {f.barcode && (
        <View style={{ gap: 8 }}>
          <T v="h2">What is inside</T>
          <Card style={{ gap: 8 }}>
            {f.ingredients ? (
              <>
                <T v="small" numberOfLines={allIngredients || f.ingredients.length <= LONG_INGREDIENTS ? undefined : INGREDIENT_LINES}>
                  {sentenceCase(f.ingredients)}
                </T>
                {f.ingredients.length > LONG_INGREDIENTS && (
                  <Pressable
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => {
                      easeLayout();
                      setAllIngredients(all => !all);
                    }}
                  >
                    <T v="label" color="brand">
                      {allIngredients ? 'Show less' : 'Show all ingredients'}
                    </T>
                  </Pressable>
                )}
              </>
            ) : (
              <T v="small" color="textMuted">
                The ingredients of this product are not on record yet. Check the back of the pack.
              </T>
            )}
          </Card>
        </View>
      )}

      {reading.table.length > 0 && (
        <Card padded={false}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: table }}
            onPress={() => {
              tap();
              easeLayout();
              setTable(shown => !shown);
            }}
            style={styles.row}
          >
            <T v="strong" style={{ flex: 1 }}>
              All nutrients
            </T>
            <T v="caption" color="textMuted">
              {basis === 'per100' || !hasServing ? per100Label.toLowerCase() : 'per serving'}
            </T>
            <Ionicons name={table ? 'chevron-up' : 'chevron-down'} size={18} color={c.textMuted} />
          </Pressable>
          {table &&
            reading.table.map(line => (
              <View key={line.label} style={[styles.tableRow, { borderTopColor: c.border }]}>
                <T v={line.indent ? 'small' : 'body'} color={line.indent ? 'textMuted' : 'text'} style={[{ flex: 1 }, line.indent && { paddingLeft: 14 }]}>
                  {line.label}
                </T>
                <T v="label" num color={line.indent ? 'textMuted' : 'text'}>
                  {line.value}
                </T>
              </View>
            ))}
        </Card>
      )}

      {!swapFirst && picks}

      {/* <T v="caption" color="textFaint" center>
        Colours compare foods by what is in {f.isBeverage ? '100 ml (drinks are judged on a stricter scale)' : '100 g'}.
        {targets.personal ? ' Daily shares use your own goal.' : ''} A guide, not medical advice.
      </T> */}

      <RatingGuide visible={guide} onClose={() => setGuide(false)} />
    </Screen>
  );
}

/** One nutrient, or the processing level: its reading at a glance, and the scale behind it when opened. */
function InsightRow({ insight, first, open, onPress }: { insight: Insight; first: boolean; open: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const color = c[TONE_COLOR[insight.tone]];
  return (
    <View style={!first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${insight.label}, ${insight.value}`}
        onPress={onPress}
        style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
      >
        <View style={[styles.icon, { backgroundColor: c[TONE_SOFT[insight.tone]] }]}>
          <Ionicons name={insight.icon} size={17} color={color} />
        </View>
        <T style={{ flex: 1 }}>{insight.label}</T>
        <T v="strong" num style={{ color }}>
          {insight.value}
        </T>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.textFaint} />
      </Pressable>
      {open && (
        <View style={styles.detail}>
          {insight.note && (
            <T v="small" color="textMuted">
              {insight.note}
            </T>
          )}
          {insight.meter && <LevelMeter {...insight.meter} />}
          {!!insight.chips?.length && (
            <View style={styles.chips}>
              {insight.chips.map(chip => (
                <View key={chip} style={[styles.chip, { backgroundColor: c.surfaceAlt }]}>
                  <T v="caption" color="textMuted">
                    {chip}
                  </T>
                </View>
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

/** A better rated product from the same shelf. */
function Pick({ food, emoji, gain, picking }: { food: Food; emoji: string; gain: number | null; picking?: string }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${foodLabel(food)}, rated ${food.rating?.score.toFixed(1)} out of 5`}
      onPress={() => router.push({ pathname: '/ratings/[id]', params: picking ? { id: food.id, picking } : { id: food.id } })}
      style={({ pressed }) => [styles.pick, { backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={styles.pickHead}>
        {gain !== null && gain > 0 ? (
          <T v="caption" style={{ color: c.gradeA }} num>
            +{gain.toFixed(1)}
          </T>
        ) : (
          <View />
        )}
        {food.rating && <ScorePill rating={food.rating} small />}
      </View>
      {food.imageUrl ? (
        <Image source={{ uri: food.imageUrl }} style={styles.pickPhoto} resizeMode="contain" />
      ) : (
        <View style={[styles.pickPhoto, styles.centered]}>
          <T style={styles.photoEmoji}>{emoji}</T>
        </View>
      )}
      <View style={styles.pickName}>
        {food.dietType && (
          <View style={styles.pickMark}>
            <DietMark type={food.dietType} size={12} />
          </View>
        )}
        <T v="label" numberOfLines={2} style={{ flex: 1 }}>
          {foodLabel(food)}
        </T>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  webNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16 },
  typical: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16 },
  heart: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  product: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  photo: { width: 92, height: 92, borderRadius: radius.md },
  photoEmoji: { fontSize: 40, lineHeight: 48 },
  centered: { alignItems: 'center', justifyContent: 'center' },
  chip: { alignSelf: 'flex-start', paddingHorizontal: 10, height: 24, borderRadius: 12, justifyContent: 'center' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  allergens: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dietChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 7 },
  pickName: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  // Lines the mark up with the first line of the name.
  pickMark: { paddingTop: 3 },
  score: { alignItems: 'center', gap: 10, paddingVertical: 22, paddingHorizontal: 18, borderRadius: radius.lg },
  verdict: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 36, borderRadius: 18 },
  verdictEmoji: { fontSize: 22, lineHeight: 28 },
  how: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 14, paddingVertical: 10 },
  icon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  // Wide enough for the meter's marker to sit over either end of the bar.
  detail: { paddingHorizontal: 28, paddingBottom: 16, gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  factEmoji: { fontSize: 24, lineHeight: 30, width: 30, textAlign: 'center' },
  tableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 42, paddingHorizontal: 14, borderTopWidth: StyleSheet.hairlineWidth },
  // Lets the picks scroll edge to edge past the screen padding.
  picksScroll: { marginHorizontal: -20, flexGrow: 0 },
  picks: { gap: 10, paddingHorizontal: 20 },
  pick: { width: 148, borderRadius: radius.md, padding: 12, gap: 8 },
  pickHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pickPhoto: { width: '100%', height: 84 },
});
