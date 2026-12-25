import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { MealTimes, Medicine, ReminderStyle, ReportFormat, Settings } from '@/api/types';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Choice, ErrorState, Field, InlineError, Loading, Segmented, ToggleRow } from '@/components/ui';
import { useSendReport, useSettings, useUpdateSettings } from '@/hooks/queries';
import { today } from '@/lib/dates';
import { DEFAULT_MEAL_TIMES, DEFAULT_SNOOZE_MIN, reminderTimes, syncReminders } from '@/lib/reminders';
import { useTheme } from '@/theme';
import { parseNumber } from '@/lib/units';
import { goBack } from '@/lib/nav';

const hhmm = (time: string) => time.slice(0, 5);

/**
 * A time as people type it, made into the "07:40" the app keeps: "7:40", "07:40" and "7.40"
 * are all twenty to eight. Null when it is not a time of day.
 */
function asTime(typed: string): string | null {
  const parts = /^(\d{1,2})[:.](\d{2})$/.exec(typed.trim());
  if (!parts) return null;
  const hour = Number(parts[1]);
  const minute = Number(parts[2]);
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${parts[2]}`;
}

const INTERVALS = [
  { value: '30', label: '30 m' },
  { value: '60', label: '1 h' },
  { value: '120', label: '2 h' },
  { value: '180', label: '3 h' },
  { value: '300', label: '5 h' },
];

const ALARM_HINT = 'Rings and buzzes like an alarm clock, for up to 2 minutes or until you answer it';

const STYLES: { value: ReminderStyle; label: string; hint: string }[] = [
  { value: 'notification', label: 'Notification', hint: 'A quiet nudge' },
  { value: 'alarm', label: 'Alarm', hint: ALARM_HINT },
  { value: 'fake_call', label: 'Incoming call', hint: 'A call-style screen from "Water". Not a real phone call. It rings off after 2 minutes.' },
];

const MEAL_STYLES: { value: NonNullable<Settings['mealReminderStyle']>; label: string; hint: string }[] = [
  { value: 'notification', label: 'Notification', hint: 'A quiet nudge' },
  { value: 'alarm', label: 'Alarm', hint: ALARM_HINT },
];

const SOUND_HINT = 'Off: it still shows up and vibrates, without a sound';

const SNOOZES = [
  { value: '5', label: '5 min' },
  { value: '10', label: '10 min' },
  { value: '15', label: '15 min' },
  { value: '30', label: '30 min' },
];

const MAX_MEDICINES = 12;

const MEALS: { key: keyof MealTimes; label: string; placeholder: string }[] = [
  { key: 'breakfast', label: 'Breakfast', placeholder: '08:30' },
  { key: 'lunch', label: 'Lunch', placeholder: '13:00' },
  { key: 'snack', label: 'Snack', placeholder: '17:00' },
  { key: 'dinner', label: 'Dinner', placeholder: '20:30' },
];

/** The meal times as typed: an empty box is a meal with no reminder. */
type MealBoxes = Record<keyof MealTimes, string>;

const REPORT_FORMATS: { value: ReportFormat; label: string }[] = [
  { value: 'image', label: 'Picture' },
  { value: 'pdf', label: 'PDF' },
];

export default function Reminders() {
  const { c } = useTheme();
  const settings = useSettings();
  const update = useUpdateSettings();
  const sendReport = useSendReport();

  const [form, setForm] = useState<Settings | null>(null);
  const [goal, setGoal] = useState('');
  const [meals, setMeals] = useState<MealBoxes>({ breakfast: '', lunch: '', snack: '', dinner: '' });
  /** The medicines as typed: a row with nothing in it is not saved. */
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    if (loaded.current || !settings.data) return;
    loaded.current = true;
    const s = settings.data;
    setForm({ ...s, waterReminderStart: hhmm(s.waterReminderStart), waterReminderEnd: hhmm(s.waterReminderEnd), dailyReportTime: hhmm(s.dailyReportTime) });
    setGoal(String(s.waterGoalMl));
    const times = s.mealTimes ?? DEFAULT_MEAL_TIMES;
    setMeals({ breakfast: times.breakfast ?? '', lunch: times.lunch ?? '', snack: times.snack ?? '', dinner: times.dinner ?? '' });
    setMedicines(s.medicines ?? []);
  }, [settings.data]);

  if (!form) {
    return (
      <Screen nav="back" title="Reminders">
        {settings.isError ? <ErrorState error={settings.error} onRetry={() => settings.refetch()} /> : <Loading shape="form" />}
      </Screen>
    );
  }

  const set = (changes: Partial<Settings>) => setForm({ ...form, ...changes });
  const goalMl = parseNumber(goal);
  // The boxes hold what was typed; everything is checked, counted and saved in its tidied form.
  const start = asTime(form.waterReminderStart);
  const end = asTime(form.waterReminderEnd);
  const reportAt = asTime(form.dailyReportTime);
  const timesValid = start !== null && end !== null && reportAt !== null && start < end;
  const tidied: Settings = { ...form, waterReminderStart: start ?? form.waterReminderStart, waterReminderEnd: end ?? form.waterReminderEnd, dailyReportTime: reportAt ?? form.dailyReportTime };
  const mealsOn = form.mealReminderEnabled ?? false;
  const mealTimesValid = MEALS.every(m => meals[m.key] === '' || asTime(meals[m.key]) !== null);
  const mealCount = MEALS.filter(m => asTime(meals[m.key]) !== null).length;
  const medicinesOn = form.medicineReminderEnabled ?? false;
  // A row left wholly empty is dropped on saving; one half filled in has to be finished.
  const filled = medicines.filter(m => m.name.trim() !== '' || m.time.trim() !== '');
  const medicinesValid = filled.every(m => m.name.trim() !== '' && asTime(m.time) !== null);
  const setMedicine = (index: number, changes: Partial<Medicine>) => setMedicines(medicines.map((m, i) => (i === index ? { ...m, ...changes } : m)));
  // The first switch-on starts with an empty row to fill in.
  const turnMedicines = (on: boolean) => {
    set(on ? { medicineReminderEnabled: on, medicineReminderSound: true } : { medicineReminderEnabled: on });
    if (on && medicines.length === 0) setMedicines([{ name: '', time: '' }]);
  };
  const snoozeMin = form.reminderSnoozeMin ?? DEFAULT_SNOOZE_MIN;
  const waterSound = form.waterReminderSound ?? true;
  const valid = goalMl !== null && goalMl >= 500 && goalMl <= 8000 && timesValid && mealTimesValid && medicinesValid;
  const count = timesValid ? reminderTimes(tidied).length : 0;

  async function save() {
    setNotice(null);
    try {
      const mealTimes: MealTimes = { breakfast: asTime(meals.breakfast), lunch: asTime(meals.lunch), snack: asTime(meals.snack), dinner: asTime(meals.dinner) };
      const saved = await update.mutateAsync({
        ...tidied,
        waterGoalMl: Math.round(goalMl!),
        mealReminderEnabled: mealsOn,
        mealReminderStyle: form!.mealReminderStyle ?? 'notification',
        mealReminderSound: form!.mealReminderSound ?? true,
        mealTimes,
        medicineReminderEnabled: medicinesOn,
        medicineReminderStyle: form!.medicineReminderStyle ?? 'notification',
        medicineReminderSound: form!.medicineReminderSound ?? true,
        waterReminderSound: waterSound,
        medicines: filled.map(m => ({ name: m.name.trim(), time: asTime(m.time)! })),
        reminderSnoozeMin: snoozeMin,
      });
      // Saving is where the phone's permission question belongs.
      const result = await syncReminders(saved, { ask: true });
      const wanted = saved.waterReminderEnabled || saved.mealReminderEnabled || saved.medicineReminderEnabled || saved.dailyReportPush;
      if (wanted && result === 'denied') {
        setNotice('Saved, but notifications are switched off for GetFit 360. Allow them in your phone settings to get reminders.');
        return;
      }
      if (wanted && result === 'unsupported') {
        setNotice('Saved. Reminders ring in the installed phone app; the browser and Expo Go cannot schedule them.');
        return;
      }
      goBack();
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <Screen
      nav="back"
      title="Reminders"
      footer={<Button title="Save" onPress={save} loading={update.isPending} disabled={!valid} />}
    >
      <T v="h2">Meal times</T>
      <Card style={{ paddingVertical: 4 }}>
        <ToggleRow
          title="Remind me when it's time to eat"
          hint={mealsOn && mealCount ? `${mealCount} ${mealCount === 1 ? 'reminder' : 'reminders'} a day` : undefined}
          value={mealsOn}
          onChange={mealReminderEnabled => set(mealReminderEnabled ? { mealReminderEnabled, mealReminderSound: true } : { mealReminderEnabled })}
          last
        />
      </Card>
      {mealsOn && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {MEALS.map(m => (
              <View key={m.key} style={{ flexBasis: '45%', flexGrow: 1 }}>
                <Field
                  label={m.label}
                  value={meals[m.key]}
                  onChangeText={time => setMeals({ ...meals, [m.key]: time.trim() })}
                  placeholder={m.placeholder}
                  maxLength={5}
                />
              </View>
            ))}
          </View>
          {mealTimesValid ? (
            <T v="caption" color="textFaint">
              Use 24-hour times like 13:00. Leave a box empty to skip that meal. If a meal is still not logged 45 minutes later, you get one more gentle nudge.
            </T>
          ) : (
            <InlineError error="Use 24-hour times like 08:30 or 13:00, or leave the box empty." />
          )}
          <T v="label" color="textMuted">
            How to remind you
          </T>
          {MEAL_STYLES.map(style => (
            <Choice
              key={style.value}
              title={style.label}
              subtitle={style.hint}
              selected={(form.mealReminderStyle ?? 'notification') === style.value}
              onPress={() => set({ mealReminderStyle: style.value })}
            />
          ))}
          <Card style={{ paddingVertical: 4 }}>
            <ToggleRow title="Play a sound" hint={SOUND_HINT} value={form.mealReminderSound ?? true} onChange={mealReminderSound => set({ mealReminderSound })} last />
          </Card>
        </>
      )}

      <T v="h2" style={{ marginTop: 8 }}>
        Medicines
      </T>
      <Card style={{ paddingVertical: 4 }}>
        <ToggleRow
          title="Remind me to take my medicine"
          hint={medicinesOn && filled.length ? `${filled.length} ${filled.length === 1 ? 'reminder' : 'reminders'} a day` : undefined}
          value={medicinesOn}
          onChange={turnMedicines}
          last
        />
      </Card>
      {medicinesOn && (
        <>
          {medicines.map((medicine, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Field label={i === 0 ? 'Medicine' : undefined} value={medicine.name} onChangeText={name => setMedicine(i, { name })} placeholder="e.g. Vitamin D" maxLength={60} accessibilityLabel="Medicine name" />
              </View>
              <View style={{ width: 96 }}>
                <Field label={i === 0 ? 'Time' : undefined} value={medicine.time} onChangeText={time => setMedicine(i, { time: time.trim() })} placeholder="09:00" maxLength={5} accessibilityLabel="Time to take it" />
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${medicine.name.trim() || 'this medicine'}`}
                hitSlop={8}
                onPress={() => setMedicines(medicines.filter((_, n) => n !== i))}
                style={{ height: 54, justifyContent: 'center' }}
              >
                <Ionicons name="close-circle" size={22} color={c.textFaint} />
              </Pressable>
            </View>
          ))}
          {!medicinesValid && <InlineError error="Give each medicine a name and a 24-hour time like 09:00 or 21:30." />}
          {medicines.length < MAX_MEDICINES && (
            <Button title="Add a medicine" icon="add" variant="secondary" small onPress={() => setMedicines([...medicines, { name: '', time: '' }])} style={{ alignSelf: 'flex-start' }} />
          )}
          <T v="caption" color="textFaint">
            One reminder a day for each. For a medicine taken twice a day, add it twice with the two times.
          </T>
          <T v="label" color="textMuted">
            How to remind you
          </T>
          {MEAL_STYLES.map(style => (
            <Choice
              key={style.value}
              title={style.label}
              subtitle={style.hint}
              selected={(form.medicineReminderStyle ?? 'notification') === style.value}
              onPress={() => set({ medicineReminderStyle: style.value })}
            />
          ))}
          <Card style={{ paddingVertical: 4 }}>
            <ToggleRow title="Play a sound" hint={SOUND_HINT} value={form.medicineReminderSound ?? true} onChange={medicineReminderSound => set({ medicineReminderSound })} last />
          </Card>
        </>
      )}

      <T v="h2" style={{ marginTop: 8 }}>
        Water
      </T>
      <Field label="Daily water goal" value={goal} onChangeText={setGoal} keyboardType="number-pad" suffix="ml" />

      <Card style={{ paddingVertical: 4 }}>
        <ToggleRow
          title="Remind me to drink water"
          hint={form.waterReminderEnabled && count ? `${count} reminders a day` : undefined}
          value={form.waterReminderEnabled}
          onChange={waterReminderEnabled => set(waterReminderEnabled ? { waterReminderEnabled, waterReminderSound: true } : { waterReminderEnabled })}
          last
        />
      </Card>

      {form.waterReminderEnabled && (
        <>
          <T v="label" color="textMuted">
            How often
          </T>
          <Segmented
            options={INTERVALS}
            value={String(form.waterReminderIntervalMin)}
            onChange={v => set({ waterReminderIntervalMin: Number(v) })}
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field label="From" value={form.waterReminderStart} onChangeText={waterReminderStart => set({ waterReminderStart })} placeholder="09:00" maxLength={5} />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Until" value={form.waterReminderEnd} onChangeText={waterReminderEnd => set({ waterReminderEnd })} placeholder="21:00" maxLength={5} />
            </View>
          </View>
          {!timesValid && <InlineError error="Use 24-hour times like 09:00, with the start before the end." />}

          <T v="label" color="textMuted">
            Remind me with
          </T>
          {STYLES.map(s => (
            <Choice
              key={s.value}
              title={s.label}
              subtitle={s.hint}
              selected={form.waterReminderStyle === s.value}
              onPress={() => set({ waterReminderStyle: s.value })}
            />
          ))}
          <Card style={{ paddingVertical: 4 }}>
            <ToggleRow
              title={form.waterReminderStyle === 'fake_call' ? 'Ring with a sound' : 'Play a sound'}
              hint={SOUND_HINT}
              value={waterSound}
              onChange={waterReminderSound => set({ waterReminderSound })}
              last
            />
          </Card>
          {form.waterReminderStyle === 'fake_call' && (
            <Button title="Preview the call screen" variant="ghost" small onPress={() => router.push({ pathname: '/call', params: { sound: waterSound ? '1' : '0' } })} />
          )}
        </>
      )}

      {form.waterReminderEnabled && (
        <T v="caption" color="textFaint">
          Reminders follow what you drink: after you log water the next one waits a full interval, and they stop for the day once you reach your goal.
        </T>
      )}

      <T v="h2" style={{ marginTop: 8 }}>
        Snooze
      </T>
      <Segmented options={SNOOZES} value={String(snoozeMin)} onChange={v => set({ reminderSnoozeMin: Number(v) })} />
      <T v="caption" color="textFaint">
        How long a reminder waits when you press Snooze on it. An alarm or a call nobody answers stops by itself after 2 minutes.
      </T>

      <T v="h2" style={{ marginTop: 8 }}>
        End-of-day report
      </T>
      <Card style={{ paddingVertical: 4 }}>
        <ToggleRow title="Notify me on this phone" hint="Tap it to see the day's report" value={form.dailyReportPush} onChange={dailyReportPush => set({ dailyReportPush })} />
        <ToggleRow title="Send by email" value={form.dailyReportEmail} onChange={dailyReportEmail => set({ dailyReportEmail })} last />
      </Card>
      {(form.dailyReportPush || form.dailyReportEmail) && (
        <Field label="Send at" value={form.dailyReportTime} onChangeText={dailyReportTime => set({ dailyReportTime })} placeholder="21:00" maxLength={5} />
      )}

      <T v="label" color="textMuted">
        Save and share reports as
      </T>
      <Segmented options={REPORT_FORMATS} value={form.reportFormat ?? 'image'} onChange={reportFormat => set({ reportFormat })} />
      <T v="caption" color="textFaint">
        This is what the Share button sends. WhatsApp and the email always get a PDF, and the community shows the report itself.
      </T>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="See today's report" variant="secondary" small style={{ flex: 1 }} onPress={() => router.push({ pathname: '/report', params: { date: today() } })} />
        <Button
          title={sendReport.isSuccess ? 'Sent' : 'Send me a test'}
          variant="secondary"
          small
          style={{ flex: 1 }}
          loading={sendReport.isPending}
          onPress={() => sendReport.mutate()}
        />
      </View>
      <T v="caption" color="textFaint">
        The test uses the settings you last saved.
      </T>

      <InlineError error={notice ?? update.error ?? sendReport.error} />
    </Screen>
  );
}
