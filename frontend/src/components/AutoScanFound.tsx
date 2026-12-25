import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';
import { useAuth } from '@/auth/AuthContext';
import { useCreateMeal, useDay } from '@/hooks/queries';
import { mealWarnings } from '@/lib/health';
import { dropFound, type FoundMeal, markFoundSeen, useAutoScan, useReadingPhoto } from '@/lib/autoScan';
import { clockTime, dayLabel } from '@/lib/dates';
import { draftStore } from '@/lib/draft';
import { saveMealPhoto } from '@/lib/mealPhotos';
import { mealLabel } from '@/lib/meals';
import { isLocalId } from '@/lib/offline';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { radius, useTheme } from '@/theme';
import { Button, tap } from './Button';
import { MealPhoto } from './MealPhoto';
import { Sheet } from './Sheet';
import { T } from './T';
import { Card } from './ui';

/**
 * Meals auto-scan found in the user's camera photos, for Today. New ones come up in a sheet
 * by themselves: the photos, each with a small cross to take it out, and one button that logs
 * the rest. Once seen, a card stays on Today until each is logged or taken out.
 */
export function AutoScanFound() {
  const { c } = useTheme();
  const { found } = useAutoScan();
  const readingNow = useReadingPhoto();
  const create = useCreateMeal();
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  /** Being logged, one meal after another. */
  const [logging, setLogging] = useState(false);
  const fresh = found.some(f => !f.seen);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  // New meals pop up, but only on this screen: not over a screen the user is busy on.
  const shown = open || (fresh && focused);

  function close() {
    setOpen(false);
    markFoundSeen();
  }

  /** Logs every meal still on the list. One that fails stays, with the ones after it, to try again. */
  async function logAll() {
    if (logging) return;
    setLogging(true);
    let added = 0;
    try {
      for (const meal of found) {
        const saved = await create.mutateAsync({
          mealType: meal.mealType,
          logDate: meal.logDate,
          inputMethod: 'camera',
          aiAnalysisId: meal.analysisId,
          loggedAt: new Date(meal.takenAt).toISOString(),
          items: meal.items,
        });
        if (!isLocalId(saved.id)) await saveMealPhoto(saved.id, meal.photoUri);
        dropFound(meal.id);
        added++;
      }
      toast(added === 1 ? 'Meal logged' : `${added} meals logged`);
      close();
    } catch {
      toast(added ? `${added} logged. The rest couldn't be saved, please try again.` : "That couldn't be saved. Please try again.");
    } finally {
      setLogging(false);
    }
  }

  // A food photo spotted by the phone, while the AI reads what is in it: shown at once, so a
  // photo just taken is seen to be found the moment the app opens.
  const readingCard = readingNow && (
    <Card style={[styles.card, { backgroundColor: c.brandSoft }]}>
      <Image source={{ uri: readingNow.uri }} style={styles.cardPhoto} accessibilityIgnoresInvertColors />
      <View style={{ flex: 1, gap: 2 }}>
        <T v="strong">A meal photo found in your gallery</T>
        <T v="small" color="textMuted">
          Reading what is in it…
        </T>
      </View>
      <ActivityIndicator color={c.brand} />
    </Card>
  );

  if (!found.length) return readingCard || null;
  const one = found.length === 1;
  const title = one ? 'A meal found in your photos' : `${found.length} meals found in your photos`;

  return (
    <>
      {readingCard}
      <Card
        onPress={() => {
          tap();
          setOpen(true);
        }}
        style={[styles.card, { backgroundColor: c.brandSoft }]}
      >
        <View style={[styles.cardIcon, { backgroundColor: c.brand }]}>
          <Ionicons name="images" size={20} color={c.onBrand} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="strong">{title}</T>
          <T v="small" color="textMuted">
            Tap to check and log {one ? 'it' : 'them'}
          </T>
        </View>
        <Ionicons name="chevron-forward" size={18} color={c.brand} />
      </Card>

      <Sheet visible={shown} onClose={close} title={title}>
        <T v="small" color="textMuted">
          {one
            ? 'This photo was found in your gallery. Take it out with the cross if you did not eat it, or log it.'
            : 'These photos were found in your gallery. Take out any you did not eat with the cross, then log the rest.'}
        </T>
        {found.map(meal => (
          <FoundRow key={meal.id} meal={meal} busy={logging} onLeave={close} />
        ))}
        <Button title={one ? 'Log this meal' : `Log ${found.length} meals`} icon="checkmark" onPress={logAll} loading={logging} />
        <T v="caption" color="textMuted" center>
          Nothing is logged until you press the button. Tap “Change” on a meal to fix what is in it first.
        </T>
      </Sheet>
    </>
  );
}

/** One found meal: its photo with a cross to take it out, when it was, what is in it, and the way to change it. */
function FoundRow({ meal, busy, onLeave }: { meal: FoundMeal; busy: boolean; onLeave: () => void }) {
  const { c } = useTheme();
  const day = useDay(meal.logDate).data;
  const label = mealLabel(meal.mealType);
  const kcal = meal.items.reduce((sum, item) => sum + item.caloriesKcal, 0);
  const takenAt = new Date(meal.takenAt).toISOString();
  // The same meal may have been logged by hand already: say so, rather than log it twice.
  const logged = day?.meals.filter(m => m.mealType === meal.mealType).reduce((sum, m) => sum + m.totals.caloriesKcal, 0) ?? 0;
  // Food that may not suit the user (an allergen, their diet, a high health level) is said so here, as on the review screen.
  const warnings = mealWarnings(meal.items, useAuth().profile);

  function change() {
    tap();
    draftStore.start({
      mealType: meal.mealType,
      logDate: meal.logDate,
      inputMethod: 'camera',
      aiAnalysisId: meal.analysisId,
      photoUri: meal.photoUri,
      loggedAt: takenAt,
      items: meal.items,
    });
    // The review screen shows the photo until the meal is saved, so it is kept for now.
    dropFound(meal.id, { keepPhoto: true });
    onLeave();
    router.push('/log/review');
  }

  return (
    <View style={[styles.row, { backgroundColor: c.surfaceAlt }]}>
      <View style={styles.top}>
        <View>
          <MealPhoto uri={meal.photoUri} size={84} />
          {/* On the corner of the photo, where a picture is taken out of a set everywhere else. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Take out ${label.toLowerCase()}, ${clockTime(takenAt)}`}
            hitSlop={10}
            disabled={busy}
            onPress={() => {
              tap();
              dropFound(meal.id);
            }}
            style={[styles.cross, { backgroundColor: c.text, borderColor: c.surfaceAlt }]}
          >
            <Ionicons name="close" size={14} color={c.surface} />
          </Pressable>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.head}>
            <T v="strong" style={{ flex: 1 }}>
              {label}
            </T>
            <T v="label" num>
              {fmt(kcal)} kcal
            </T>
          </View>
          <T v="caption" color="textMuted">
            {dayLabel(meal.logDate)}, {clockTime(takenAt)}
          </T>
          <T v="small" numberOfLines={2}>
            {meal.items.map(item => item.name).join(', ')}
          </T>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Change ${label.toLowerCase()} before logging`}
            hitSlop={8}
            disabled={busy}
            onPress={change}
            style={styles.change}
          >
            <Ionicons name="create-outline" size={14} color={c.brand} />
            <T v="label" color="brand">
              Change
            </T>
          </Pressable>
        </View>
      </View>

      {logged > 0 && (
        <View style={[styles.note, { backgroundColor: c.surface }]}>
          <Ionicons name="information-circle-outline" size={16} color={c.textMuted} />
          <T v="caption" color="textMuted" style={{ flex: 1 }}>
            {label} {dayLabel(meal.logDate).toLowerCase()} already has {fmt(logged)} kcal logged. Take this out if it is the same meal.
          </T>
        </View>
      )}

      {warnings.length > 0 && (
        <View style={[styles.note, { backgroundColor: c.dangerSoft }]}>
          <Ionicons name="alert-circle" size={16} color={c.danger} />
          <T v="caption" style={{ flex: 1, color: c.danger }}>
            Please check before you eat it: {warnings.map(w => `${w.words.toLowerCase()} (${w.item.name.toLowerCase()})`).join(', ')}. We may
            be wrong, but if you are not sure, check with the chef.
          </T>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  cardPhoto: { width: 44, height: 44, borderRadius: 14 },
  cardIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  row: { gap: 10, padding: 12, borderRadius: radius.md },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  cross: { position: 'absolute', top: -6, left: -6, width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  change: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginTop: 4 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: radius.sm },
});
