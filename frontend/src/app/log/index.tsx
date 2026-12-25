import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { ApiError } from '@/api/errors';
import type { Analysis, Meal, PlanItem } from '@/api/types';
import { Button, tap } from '@/components/Button';
import { AutoScanFound } from '@/components/AutoScanFound';
import { AutoScanToggle } from '@/components/AutoScanToggle';
import { CameraGuideButton } from '@/components/CameraGuide';
import { type CameraMode, CameraPanel } from '@/components/CameraPanel';
import { MissingProduct } from '@/components/MissingProduct';
import { PlannedPicks } from '@/components/PlannedPicks';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Field, InlineError, Segmented } from '@/components/ui';
import {
  useAiStatus,
  useAnalyze,
  useBarcodeLookup,
  useCreateMeal,
  useFavoriteMeals,
  usePlanActions,
  usePlanToday,
  useRecentMeals,
} from '@/hooks/queries';
import { useLookupLabel } from '@/hooks/useLookupLabel';
import { useSpeech } from '@/hooks/useSpeech';
import { dayLabel, today } from '@/lib/dates';
import { draftStore, foodPicker, useDraft } from '@/lib/draft';
import { MEAL_TYPES, mealLabel } from '@/lib/meals';
import { foodToItem } from '@/lib/nutrition';
import { useOfflineStatus } from '@/lib/offline';
import { type MealPhotoFile, pickMealPhoto, prepareMealPhoto } from '@/lib/photo';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { useTheme } from '@/theme';
import { goBack } from '@/lib/nav';

/** The camera takes about this share of the screen, within sensible limits. */
const CAMERA_SHARE = 0.34;
const CAMERA_MIN = 230;
const CAMERA_MAX = 340;

export default function LogMeal() {
  const { c } = useTheme();
  const { height: screenHeight } = useWindowDimensions();
  const draft = useDraft();
  const analyze = useAnalyze();
  const lookup = useBarcodeLookup();
  const lookupLabel = useLookupLabel(lookup.isPending);
  const create = useCreateMeal();
  const { online } = useOfflineStatus();
  // Until the server says otherwise, assume AI is there so the screen does not jump.
  const aiAvailable = useAiStatus().data?.available !== false && online;
  const recent = useRecentMeals();
  const favorites = useFavoriteMeals();
  const plan = usePlanToday();
  const { logMeal } = usePlanActions();

  const [cameraMode, setCameraMode] = useState<CameraMode>('photo');
  const [text, setText] = useState('');
  const [spoken, setSpoken] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  /** The barcode of a scanned pack that is not in the product database. */
  const [missing, setMissing] = useState<string | null>(null);
  const [spokenLanguage, setSpokenLanguage] = useState<string | null>(null);
  // A spoken meal is worked out straight away: the review screen is where it is checked.
  const speech = useSpeech((words, language) => {
    setText(words);
    setSpoken(true);
    setSpokenLanguage(language);
    void analyzeText(words, language);
  });

  const busy = speech.working || analyze.isPending || photoBusy || lookup.isPending || create.isPending;

  /** `heard` when it was just spoken; otherwise what is in the box. */
  async function analyzeText(heard?: string, heardIn?: string | null) {
    setError(null);
    try {
      const inputMethod = heard || spoken ? 'voice' : 'typed';
      const result = await analyze.mutateAsync({ type: 'text', text: (heard ?? text).trim(), inputMethod, mealType: draft.mealType });
      if (!result.items.length) return setError(result.notes || "We couldn't find any food in that. Try describing it differently.");
      draftStore.patch({ items: result.items, aiAnalysisId: result.analysisId, inputMethod, spokenLanguage: inputMethod === 'voice' ? (heard ? (heardIn ?? null) : spokenLanguage) : null });
      router.replace('/log/review');
    } catch (err) {
      setError(err);
    }
  }

  /**
   * The photo can show a meal or a menu; the analysis says which. It is sent with the request
   * for the AI to read and is not stored on the server; the copy on this phone is what the
   * diary shows.
   */
  async function analyzePhoto(file: MealPhotoFile) {
    const result: Analysis = await analyze.mutateAsync({
      type: 'image',
      imageBase64: file.base64,
      inputMethod: 'camera',
      mealType: draft.mealType,
    });
    if (!result.items.length) {
      return setError(result.notes || "We couldn't see any food or a menu in that photo. Try another one.");
    }
    const photo = { aiAnalysisId: result.analysisId, inputMethod: 'camera' as const, photoUri: file.uri };
    if (result.kind === 'menu') {
      // A menu lists more than anyone eats: the user picks what they had.
      draftStore.patch({ ...photo, items: [], choices: result.items });
      router.replace('/log/menu');
    } else {
      draftStore.patch({ ...photo, items: result.items });
      router.replace('/log/review');
    }
  }

  async function onCameraPhoto(photo: { uri: string; width: number; height: number }) {
    setError(null);
    setPhotoBusy(true);
    try {
      await analyzePhoto(await prepareMealPhoto(photo));
    } catch (err) {
      setError(err);
    } finally {
      setPhotoBusy(false);
    }
  }

  async function onChoosePhoto() {
    setError(null);
    try {
      const file = await pickMealPhoto('library');
      if (!file) return;
      setPhotoBusy(true);
      await analyzePhoto(file);
    } catch (err) {
      setError(err);
    } finally {
      setPhotoBusy(false);
    }
  }

  async function onBarcode(code: string) {
    setError(null);
    setMissing(null);
    try {
      const food = await lookup.mutateAsync(code);
      draftStore.patch({ inputMethod: 'manual', items: [...draft.items, foodToItem(food)] });
      if (food.aiSources) toast('Found on the web and added to our list. Check the numbers against your pack');
      // The review screen shows the product's rating and the way to its page.
      router.replace('/log/review');
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setMissing(code);
      else setError(err);
    }
  }

  function search() {
    foodPicker.setReceiver(null);
    router.replace({ pathname: '/log/search', params: { then: 'review' } });
  }

  function reuse(meal: Meal) {
    draftStore.patch({ inputMethod: 'manual', items: meal.items.map(({ id: _id, ...rest }) => rest) });
    router.replace('/log/review');
  }

  /** A favourite goes straight into the diary, under the meal and day chosen above. */
  async function logFavorite(meal: Meal) {
    setError(null);
    try {
      await create.mutateAsync({
        mealType: draft.mealType,
        logDate: draft.logDate,
        inputMethod: 'manual',
        title: meal.title,
        items: meal.items.map(({ id: _id, ...rest }) => rest),
      });
      toast(`Favourite added to ${mealLabel(draft.mealType).toLowerCase()}`);
      goBack();
    } catch (err) {
      setError(err);
    }
  }

  // The plan endpoint describes today only.
  const planned = draft.logDate === today() ? plan.data?.meals.find(m => m.mealType === draft.mealType) : undefined;

  /** One food of the plan goes into the meal being logged, to review, change or add to. */
  function addPlanned(item: PlanItem) {
    const { id, dayIndex: _day, mealType: _meal, cookingInstructions: _how, ...food } = item;
    draftStore.patch({ inputMethod: 'meal_plan', mealPlanItemId: draft.mealPlanItemId ?? id ?? null, items: [...draft.items, food] });
    router.replace('/log/review');
  }

  const cameraHeight = Math.min(CAMERA_MAX, Math.max(CAMERA_MIN, Math.round(screenHeight * CAMERA_SHARE)));

  return (
    <Screen
      nav="close"
      title={draft.logDate ? `Log · ${dayLabel(draft.logDate)}` : 'Log a meal'}
      // Tips for a photo the AI can read well, where the camera is.
      right={online ? <CameraGuideButton /> : undefined}
    >
      {/* At the top, where it is seen: whether meals are also found in the photos taken with the camera. */}
      {aiAvailable && <AutoScanToggle />}
      {/* Meals found in the gallery: the user picks what to log. */}
      <AutoScanFound />
      {/* Kept on the screen when the connection drops: the phone can seem offline for a moment as the
          app comes back to the front, and taking the camera off and putting it back then leaves it blank
          (see CameraPanel). Offline, it only scans barcodes, and the lookup says if it cannot be done. */}
      <CameraPanel
        photos={aiAvailable}
        height={cameraHeight}
        square
        mode={cameraMode}
        onModeChange={setCameraMode}
        onPhoto={onCameraPhoto}
        onBarcode={onBarcode}
        onGallery={onChoosePhoto}
        busy={photoBusy || lookup.isPending}
        busyLabel={lookup.isPending ? lookupLabel :'Reading your photo… You can switch apps, it carries on.'}
      />
      {!online && (
        <T v="small" color="textMuted">
          You are offline. Photos and typed descriptions need a connection, but you can still pick a favourite, a recent
          meal or search the foods saved on this phone.
        </T>
      )}

      <Segmented
        options={MEAL_TYPES.map(m => ({ value: m.value, label: m.label }))}
        value={draft.mealType}
        onChange={mealType => draftStore.patch({ mealType })}
      />

      <InlineError error={error ?? speech.error} />
      {missing && <MissingProduct barcode={missing} onClose={() => setMissing(null)} />}

      {/* What the plan says for this meal comes before every other way of finding a food. */}
      {planned && plan.data?.plan && (
        <PlannedPicks
          plan={plan.data.plan}
          meal={planned}
          disabled={busy}
          onAdd={addPlanned}
          logging={logMeal.isPending}
          onLogAll={() =>
            logMeal.mutate(planned.mealType, {
              onSuccess: () => {
                toast(`Added to ${mealLabel(planned.mealType).toLowerCase()}`);
                goBack();
              },
              onError: setError,
            })
          }
        />
      )}

      {!!favorites.data?.length && (
        <View style={{ gap: 8 }}>
          <T v="label" color="textMuted">
            Favourites · tap to add to {mealLabel(draft.mealType).toLowerCase()}
          </T>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.favScroll} contentContainerStyle={styles.favs}>
            {favorites.data.map(meal => (
              <Pressable
                key={meal.id}
                accessibilityRole="button"
                accessibilityLabel={`Add favourite: ${meal.items.map(i => i.name).join(', ')}`}
                disabled={busy}
                onPress={() => {
                  tap();
                  logFavorite(meal);
                }}
                style={({ pressed }) => [styles.fav, { backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 }]}
              >
                <View style={styles.favHead}>
                  <Ionicons name="heart" size={14} color={c.danger} />
                  <T v="label" num>
                    {fmt(meal.totals.caloriesKcal)} kcal
                  </T>
                </View>
                <T v="small" numberOfLines={2}>
                  {meal.title || meal.items.map(i => i.name).join(', ')}
                </T>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}

      {aiAvailable && (
        <View style={{ gap: 10 }}>
          <Field
            value={text}
            onChangeText={t => {
              setText(t);
              setSpoken(false);
            }}
            placeholder={speech.listening ? 'Listening… speak in any Indian language, then tap stop' : 'What did you eat? e.g. 2 rotis, dal and a bowl of rice'}
            multiline
            // Two lines tall: room for a meal in a sentence without pushing the buttons off the screen.
            numberOfLines={2}
            style={styles.describe}
            editable={!busy}
            accessibilityLabel="Describe your meal"
          />
          <View style={styles.actions}>
            {speech.supported && (
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                accessibilityLabel={speech.listening ? 'Stop listening' : 'Speak your meal'}
                onPress={() => (speech.listening ? speech.stop() : speech.start())}
                style={[styles.mic, { backgroundColor: speech.listening ? c.danger : c.surface }]}
              >
                <Ionicons name={speech.listening ? 'stop' : 'mic'} size={22} color={speech.listening ? '#fff' : c.brand} />
              </Pressable>
            )}
            <Button
              title={speech.working ? 'Listening back…' : analyze.isPending && !photoBusy ? 'Working it out…' : 'Work out nutrition'}
              icon="sparkles"
              onPress={() => analyzeText()}
              disabled={text.trim().length < 2 || busy}
              style={{ flex: 1 }}
            />
          </View>
          {!speech.supported && Platform.OS !== 'web' && (
            <T v="caption" color="textFaint">
              To speak instead of typing, use the microphone key on your keyboard.
            </T>
          )}
        </View>
      )}

      <View style={styles.tiles}>
        <Tile icon="search" label="Search foods" disabled={busy} onPress={search} />
        <Tile
          icon="leaf"
          label="Healthy ideas"
          disabled={busy}
          onPress={() => router.replace({ pathname: '/ideas', params: { meal: draft.mealType } })}
        />
        {aiAvailable && <Tile icon="bulb" label="Suggest a meal" disabled={busy} onPress={() => router.replace('/log/suggest')} />}
      </View>

      {recent.data && recent.data.length > 0 && (
        <>
          <T v="h2" style={{ marginTop: 8 }}>
            Recent meals
          </T>
          <Card padded={false}>
            {recent.data.slice(0, 5).map((meal, i) => (
              <Pressable
                key={meal.id}
                accessibilityRole="button"
                disabled={busy}
                onPress={() => {
                  tap();
                  reuse(meal);
                }}
                style={({ pressed }) => [
                  styles.recent,
                  i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
                  pressed && { opacity: 0.6 },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <T numberOfLines={1}>{meal.items.map(it => it.name).join(', ')}</T>
                  <T v="caption" color="textMuted">
                    {mealLabel(meal.mealType)} · {dayLabel(meal.logDate)}
                  </T>
                </View>
                <T v="small" color="textMuted" num>
                  {fmt(meal.totals.caloriesKcal)} kcal
                </T>
                <Ionicons name="add-circle-outline" size={22} color={c.brand} />
              </Pressable>
            ))}
          </Card>
        </>
      )}
    </Screen>
  );
}

function Tile({
  icon,
  label,
  onPress,
  disabled,
  busy,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.tile, { backgroundColor: c.surface, opacity: disabled && !busy ? 0.5 : pressed ? 0.7 : 1 }]}
    >
      {busy ? <ActivityIndicator color={c.brand} /> : <Ionicons name={icon} size={24} color={c.brand} />}
      <T v="caption" color="textMuted" center>
        {busy ? 'Analysing…' : label}
      </T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  describe: { minHeight: 68, maxHeight: 120 },
  actions: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  mic: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, minHeight: 88, borderRadius: 20, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 8 },
  recent: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, minHeight: 60 },
  // Lets the favourites scroll edge to edge past the screen padding.
  favScroll: { marginHorizontal: -20, flexGrow: 0 },
  favs: { gap: 10, paddingHorizontal: 20 },
  fav: { width: 150, minHeight: 78, borderRadius: 18, padding: 12, gap: 6 },
  favHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
