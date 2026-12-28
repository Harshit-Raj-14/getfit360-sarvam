import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/Button';
import { CoachReply } from '@/components/CoachReply';
import { MealWarning } from '@/components/MealWarning';
import { ItemEditor } from '@/components/ItemEditor';
import { MealPhoto } from '@/components/MealPhoto';
import { NutritionTiles } from '@/components/NutritionTiles';
import { PostMessage } from '@/components/PostMessage';
import { RatingNudge } from '@/components/RatingNudge';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Empty, InlineError, Segmented, Stepper, ToggleRow } from '@/components/ui';
import { useCreateMeal, useCreatePost, useDeleteMeal, useRelogMeal, useSetMealFavorite, useUpdateMeal } from '@/hooks/queries';
import { useLanguage } from '@/i18n';
import { isMocked } from '@/lib/config';
import { confirm } from '@/lib/confirm';
import { dayLabel, today } from '@/lib/dates';
import { mealWarnings } from '@/lib/health';
import { draftStore, foodPicker, useDraft } from '@/lib/draft';
import { MEAL_TYPES, mealLabel } from '@/lib/meals';
import { scaleItem, sumNutrients } from '@/lib/nutrition';
import { isLocalId } from '@/lib/offline';
import { removeMealPhoto, saveMealPhoto, useMealPhoto } from '@/lib/mealPhotos';
import { photoAsBase64, pickMealPhoto } from '@/lib/photo';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { radius, useTheme } from '@/theme';
import { goBack } from '@/lib/nav';

/** Below this the AI was unsure, so the item is flagged for a second look. */
const LOW_CONFIDENCE = 0.6;

export default function Review() {
  const { c } = useTheme();
  const draft = useDraft();
  const create = useCreateMeal();
  const update = useUpdateMeal(draft.editId ?? '');
  const remove = useDeleteMeal();
  const relog = useRelogMeal();
  const setFavorite = useSetMealFavorite();
  const post = useCreatePost();
  const [message, setMessage] = useState('');
  /** The meal's numbers go on the shared photo as tiles; off, the post shows no numbers at all. */
  const [showNutrition, setShowNutrition] = useState(true);
  const [favorite, setFavoriteChoice] = useState(draft.isFavorite);
  // Logged offline and not sent yet: the server does not know this meal, so it cannot be changed.
  const unsent = isLocalId(draft.editId);
  const [photoBusy, setPhotoBusy] = useState(false);
  const keptPhoto = useMealPhoto(draft.editId);
  const [error, setError] = useState<unknown>(null);
  /** The foods are open for correcting in place: names, amounts and numbers. */
  const [correcting, setCorrecting] = useState(false);

  const editing = draft.editId !== null;
  const totals = sumNutrients(draft.items);
  const fromAi = draft.aiAnalysisId !== null;
  // A photo or a typed meal says nothing about the language to answer in, so the app's own is
  // used. In English the coach still answers only those who spoke.
  const language = useLanguage();
  const coachLanguage = draft.spokenLanguage ?? (fromAi && language !== 'en-IN' ? language : null);
  const saving = create.isPending || update.isPending || post.isPending;
  const photo = draft.photoUri ?? keptPhoto;
  const sharing = draft.shareToCommunity && !!photo && !unsent;
  // Each food from the list once, however many lines of the meal it is on.
  const ratedFoodIds = [...new Set(draft.items.map(item => item.foodId).filter((id): id is string => !!id))];

  // Food that may not suit the user (an allergen, their diet, a high health level): shown once
  // in a warning, then marked in the list.
  const { profile } = useAuth();
  const warnings = mealWarnings(draft.items, profile);
  const [warned, setWarned] = useState<Set<string>>(() => new Set());
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const toWarn = warnings.filter(w => !warned.has(w.key));

  function keepWarned() {
    setWarned(new Set([...warned, ...toWarn.map(w => w.key)]));
  }

  function removeWarned() {
    const out = new Set(toWarn.map(w => w.item));
    draftStore.patch({ items: draft.items.filter(item => !out.has(item)) });
    toast(out.size === 1 ? `${toWarn[0].item.name} removed` : `${out.size} foods removed`);
  }

  async function save() {
    setError(null);
    try {
      let mealId = draft.editId;
      if (editing) {
        await update.mutateAsync({ mealType: draft.mealType, items: draft.items });
      } else {
        const meal = await create.mutateAsync({
          mealType: draft.mealType,
          logDate: draft.logDate,
          inputMethod: draft.inputMethod,
          aiAnalysisId: draft.aiAnalysisId,
          mealPlanItemId: draft.mealPlanItemId,
          ...(draft.loggedAt && { loggedAt: draft.loggedAt }),
          items: draft.items,
        });
        mealId = meal.id;
      }
      // The photo stays on this phone, filed under the meal, for the diary to show.
      if (draft.photoUri && mealId && !isLocalId(mealId)) await saveMealPhoto(mealId, draft.photoUri);
      // A meal saved while offline gets its real id later, so it cannot be marked yet.
      if (favorite !== draft.isFavorite && mealId && !isLocalId(mealId)) {
        await setFavorite.mutateAsync({ id: mealId, favorite });
      }
      const saved = editing ? 'Meal updated' : `Added to ${mealLabel(draft.mealType).toLowerCase()}`;
      if (!sharing) {
        toast(saved);
      } else if (!mealId || isLocalId(mealId)) {
        toast(`${saved}. Share it once you are back online`);
      } else {
        // The meal is saved either way; a post that fails must not look like a meal that failed.
        try {
          await post.mutateAsync({
            kind: 'meal',
            message: message.trim() || undefined,
            imageBase64: await photoAsBase64(photo!),
            mealId,
            showNutrition,
          });
          toast(`${saved} and shared to the community`);
        } catch {
          toast(`${saved}, but it couldn't be shared. Try again from the diary`);
        }
      }
      goBack();
    } catch (err) {
      setError(err);
    }
  }

  async function onDelete() {
    if (!(await confirm('Delete this meal?', 'It will be removed from your diary.', 'Delete'))) return;
    try {
      await remove.mutateAsync(draft.editId!);
      await removeMealPhoto(draft.editId!);
      toast('Meal deleted');
      goBack();
    } catch (err) {
      setError(err);
    }
  }

  async function logAgainToday() {
    setError(null);
    try {
      await relog.mutateAsync({ id: draft.editId!, logDate: today() });
      toast('Logged again for today');
      goBack();
    } catch (err) {
      setError(err);
    }
  }

  /** Attaches a picture to the meal; it shows next to the meal in the diary. */
  async function addPhoto(source: 'camera' | 'library') {
    setError(null);
    try {
      setPhotoBusy(true);
      const file = await pickMealPhoto(source);
      if (file) draftStore.patch({ photoUri: file.uri });
    } catch (err) {
      setError(err);
    } finally {
      setPhotoBusy(false);
    }
  }

  function addFood() {
    foodPicker.setReceiver(null);
    router.push('/log/search');
  }

  return (
    <Screen
      nav="back"
      title={editing ? 'Edit meal' : `Review · ${dayLabel(draft.logDate)}`}
      right={
        editing && !unsent ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Delete meal" hitSlop={12} onPress={onDelete}>
            <Ionicons name="trash-outline" size={21} color={c.danger} />
          </Pressable>
        ) : undefined
      }
      footer={
        <>
          <InlineError error={error} />
          <Button
            title={editing ? 'Save changes' : `Add to ${mealLabel(draft.mealType)}`}
            onPress={save}
            loading={saving}
            disabled={draft.items.length === 0 || unsent}
          />
        </>
      }
    >
      <Segmented
        options={MEAL_TYPES.map(m => ({ value: m.value, label: m.label }))}
        value={draft.mealType}
        onChange={mealType => draftStore.patch({ mealType })}
      />

      {draft.photoUri || keptPhoto ? (
        <MealPhoto mealId={draft.editId} uri={draft.photoUri} bannerHeight={190} radius={radius.md} />
      ) : (
        !unsent && (
          <View style={styles.photoButtons}>
            <Button title="Take a photo" icon="camera-outline" variant="secondary" small loading={photoBusy} onPress={() => addPhoto('camera')} style={{ flex: 1 }} />
            <Button title="Choose a photo" icon="image-outline" variant="secondary" small disabled={photoBusy} onPress={() => addPhoto('library')} style={{ flex: 1 }} />
          </View>
        )
      )}

      <Card style={styles.totals}>
        <View style={{ flex: 1.3 }}>
          <T v="title" num>
            {fmt(totals.caloriesKcal)}
          </T>
          <T v="caption" color="textMuted">
            kcal
          </T>
        </View>
        <Macro label="Protein" value={totals.proteinG} color={c.protein} />
        <Macro label="Carbs" value={totals.carbsG} color={c.carbs} />
        <Macro label="Fat" value={totals.fatG} color={c.fat} />
        <Macro label="Fibre" value={totals.fiberG ?? 0} color={c.fiber} />
      </Card>

      {!editing && coachLanguage && draft.items.length > 0 && <CoachReply items={draft.items} language={coachLanguage} logDate={draft.logDate} />}

      {fromAi && isMocked('ai') && (
        <InlineError error="Demo mode: this is a sample result, not a real reading of what you typed or photographed. Real analysis needs the app connected to the server." />
      )}
      {fromAi && (
        <T v="small" color="textMuted">
          These are estimates. Tap Edit to correct a food, its amount or its numbers before saving.
        </T>
      )}

      {draft.items.length > 0 && !unsent && (
        <View style={styles.editHead}>
          <T v="h2">
            {draft.items.length === 1 ? '1 food' : `${draft.items.length} foods`}
          </T>
          {/* A set width: in a row, Android measured the button as wide as the row and pushed the
              heading out of sight. */}
          <View style={styles.editButton}>
            <Button
              title={correcting ? 'Done editing' : 'Edit'}
              icon={correcting ? 'checkmark' : 'create-outline'}
              variant={correcting ? 'primary' : 'secondary'}
              small
              onPress={() => setCorrecting(!correcting)}
            />
          </View>
        </View>
      )}

      <Card padded={false}>
        {draft.items.length === 0 && <Empty icon="fast-food-outline" title="No foods yet" hint="Add at least one food to save this meal." />}
        {correcting &&
          draft.items.map((item, i) => (
            // Keyed by the list's length as well: after a food is removed the boxes are filled afresh from what is left.
            <View key={`${i}/${draft.items.length}`} style={i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>
              <ItemEditor item={item} onChange={changed => draftStore.setItem(i, changed)} onRemove={() => draftStore.removeItem(i)} />
            </View>
          ))}
        {!correcting && draft.items.map((item, i) => (
          <View key={i} style={[styles.item, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
            <Pressable
              style={{ flex: 1, gap: 2 }}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${item.name}`}
              onPress={() => router.push({ pathname: '/log/item', params: { index: String(i) } })}
            >
              <T numberOfLines={1}>{item.name}</T>
              <T v="caption" color="textMuted" num>
                {fmt(item.caloriesKcal)} kcal · {item.unit}
              </T>
              {warnings.some(w => w.item === item) && (
                <View style={styles.flag}>
                  <Ionicons name="alert-circle" size={14} color={c.danger} />
                  <T v="caption" style={{ color: c.danger, flex: 1 }} numberOfLines={2}>
                    {warnings
                      .filter(w => w.item === item)
                      .map(w => w.words)
                      .join(', ')}
                    : please check before you eat it
                  </T>
                </View>
              )}
              {item.confidence != null && item.confidence < LOW_CONFIDENCE && (
                <View style={styles.flag}>
                  <Ionicons name="help-circle" size={14} color={c.fat} />
                  <T v="caption" color="textMuted">
                    Not sure about this one
                  </T>
                </View>
              )}
            </Pressable>
            <Stepper value={item.quantity} onChange={q => draftStore.setItem(i, scaleItem(item, q))} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${item.name}`}
              hitSlop={10}
              onPress={() => draftStore.removeItem(i)}
            >
              <Ionicons name="close" size={20} color={c.textFaint} />
            </Pressable>
          </View>
        ))}
        <Pressable
          accessibilityRole="button"
          onPress={addFood}
          style={({ pressed }) => [styles.add, { borderTopColor: c.border }, pressed && { opacity: 0.6 }]}
        >
          <Ionicons name="add" size={18} color={c.brand} />
          <T v="label" color="brand">
            Add another food
          </T>
        </Pressable>
      </Card>

      {ratedFoodIds.map(foodId => (
        <RatingNudge key={foodId} foodId={foodId} />
      ))}

      {unsent ? (
        <T v="small" color="textMuted">
          This meal was logged offline and has not been sent yet. You can change it once you are back online.
        </T>
      ) : (
        <Card style={{ paddingVertical: 4 }}>
          <ToggleRow
            title="Keep as a favourite"
            value={favorite}
            onChange={setFavoriteChoice}
            last
          />
        </Card>
      )}

      {!unsent && (
        <Card style={{ paddingVertical: 4 }}>
          <ToggleRow
            title="Share to community"
            value={sharing}
            onChange={on => (photo ? draftStore.patch({ shareToCommunity: on }) : toast('Add a photo of the meal first'))}
            last={!sharing}
          />
          {sharing && (
            <>
              <ToggleRow
                title="Show nutrition on the photo"
                hint="Calories, protein, carbs, fat and fibre as tiles along the bottom"
                value={showNutrition}
                onChange={setShowNutrition}
              />
              {/* The photo as the community will see it. */}
              <View style={[styles.preview, { backgroundColor: c.surfaceAlt }]}>
                <Image source={{ uri: photo! }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                {showNutrition && <NutritionTiles meal={totals} compact />}
              </View>
              <View style={styles.message}>
                <PostMessage value={message} onChange={setMessage} />
              </View>
            </>
          )}
        </Card>
      )}

      {editing && !unsent && draft.logDate !== today() && (
        <Button
          title="Log this meal again today"
          variant="secondary"
          small
          icon="repeat"
          loading={relog.isPending}
          onPress={logAgainToday}
          style={{ alignSelf: 'flex-start' }}
        />
      )}

      {profile && (
        <MealWarning visible={focused && toWarn.length > 0} warnings={toWarn} diet={profile.dietPreference} onKeep={keepWarned} onRemove={removeWarned} />
      )}
    </Screen>
  );
}

function Macro({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View style={{ flex: 1, gap: 3 }}>
      <View style={{ width: 18, height: 4, borderRadius: 2, backgroundColor: color }} />
      <T v="strong" num>
        {fmt(value)} g
      </T>
      <T v="caption" color="textMuted">
        {label}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  photoButtons: { flexDirection: 'row', gap: 10 },
  editHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 4 },
  editButton: { width: 168 },
  message: { paddingBottom: 12 },
  preview: { width: '100%', aspectRatio: 1, borderRadius: radius.md, overflow: 'hidden', marginVertical: 12 },
  totals: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    minHeight: 50,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
