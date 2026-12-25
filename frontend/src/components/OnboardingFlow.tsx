import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ActivityLevel, Allergen, DietPreference, GoalType, HealthConditions, OnboardingInput, Sex, UnitSystem } from '@/api/types';
import { ActivityIcon } from '@/components/ActivityIcon';
import { Button, tap } from '@/components/Button';
import { CountryPicker } from '@/components/CountryPicker';
import { UsernameField } from '@/components/UsernameField';
import { DateOfBirthField, dateFromDigits } from '@/components/DateOfBirthField';
import { AllergyChips, HealthLevels } from '@/components/HealthFields';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { TermsConsentSheet } from '@/components/TermsConsentSheet';
import { Card, Choice, Field, InlineError, Segmented } from '@/components/ui';
import { BAND_LABEL, bodyMass, realisticTarget, targetLimits } from '@/lib/bodyMass';
import { countryOf, guessCountry } from '@/lib/countries';
import { ask } from '@/lib/confirm';
import { ageMonthsOn, ageOn, deviceTimezone } from '@/lib/dates';
import { ACTIVITY_LEVELS, BULK_MIN_AGE, cuisinesFor, DIETS, GOAL_TYPES, HEALTH_HABITS, MIN_AGE, PACES, RECOMMENDED_HABITS, SEXES } from '@/lib/meals';
import { bulkWeeklyGainKg, calculateTargets, dailyEnergyKcal } from '@/lib/nutrition';
import { cmToDisplay, displayToCm, displayToKg, fmt, kgToDisplay, parseNumber, weightUnit } from '@/lib/units';
import { useTheme } from '@/theme';

const STEPS = ['name', 'about', 'body', 'activity', 'goal', 'priorities', 'diet', 'health', 'cuisine', 'habits', 'plan'] as const;
type Step = (typeof STEPS)[number];
// A client's username was chosen when their account was made, or they pick one themselves later.
const CLIENT_STEPS: readonly Step[] = STEPS.filter(s => s !== 'name');

// What the app accepts; the same limits are explained to the user when a value is outside them.
const MIN_WEIGHT_KG = 30;
const MAX_WEIGHT_KG = 300;
const MIN_HEIGHT_CM = 100;
const MAX_HEIGHT_CM = 250;

const MEALS_PER_DAY = ['2', '3', '4', '5+'];

const CHALLENGES = [
  { value: 'snacking', label: 'Snacking between meals' },
  { value: 'sweets', label: 'A sweet tooth' },
  { value: 'eating_out', label: 'Eating out often' },
  { value: 'late_dinner', label: 'Late dinners' },
  { value: 'skipping_meals', label: 'Skipping meals' },
  { value: 'low_water', label: 'Not drinking enough water' },
];

/** A glass of water, for saying a goal in glasses. */
const GLASS_ML = 250;

/** The daily water goals offered, in ml. */
const WATER_OPTIONS_ML = [1500, 2000, 2500, 3000, 3500, 4000];

/** What is suggested before the details it is worked out from are in. */
const DEFAULT_WATER_ML = 2500;

/**
 * About 1 ml of water for every kcal burned in a day, so it follows sex, age, height, weight
 * and activity together, and a litre on top of that. Rounded to half a litre so it is always
 * one of the options.
 */
const suggestedWaterMl = (energyKcal: number) => Math.min(4000, Math.max(1500, Math.round(energyKcal / 500) * 500 + 1000));

interface Props {
  /** Set when a dietitian answers for a client: the username step is left out and the words say "their". */
  forClient?: { id: string; name: string };
  /** Saves the answers. Resolves once they are kept; its error is shown on the last step. */
  onSubmit: (input: OnboardingInput) => Promise<unknown>;
  /**
   * Back from the first step. Left out for a new user's own questions, where it would sign
   * them out: a tap meant for the previous question must not do that. `onSignOut` is offered
   * on the first step instead, asked about first.
   */
  onExit?: () => void;
  /** Signs out, for someone who signed in with the wrong account. */
  onSignOut?: () => void;
  /** Told each question the user comes to: 0 is the first. */
  onStepChange?: (step: number) => void;
  /**
   * Keeps the username for the user as they leave its question, so nobody else can take it
   * before they finish. Rejects (e.g. taken meanwhile) to keep them on the question.
   */
  onClaimUsername?: (username: string) => Promise<unknown>;
}

/**
 * The first-run questions: about the person, their body, goal and habits, ending on the daily
 * goals worked out from them. Answered by a new user for themselves, or by a dietitian for a client.
 */
export function OnboardingFlow({ forClient, onSubmit, onExit, onSignOut, onStepChange, onClaimUsername }: Props) {
  const { c } = useTheme();
  const steps: readonly Step[] = forClient ? CLIENT_STEPS : STEPS;
  const [step, setStep] = useState(0);
  useEffect(() => {
    onStepChange?.(step);
  }, [step, onStepChange]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  /** The terms and privacy panel, opened by the last button of the user's own onboarding. */
  const [consentOpen, setConsentOpen] = useState(false);
  /** The username already kept for the user: leaving its question again without changing it asks nothing. */
  const [claimed, setClaimed] = useState<string | null>(null);
  const [claimError, setClaimError] = useState<unknown>(null);
  /** The same sentence said to the person themselves, or to a dietitian about her client. */
  const say = (own: string, theirs: string) => (forClient ? theirs : own);
  const your = say('your', 'their');

  const [username, setUsername] = useState('');
  const [usernameOk, setUsernameOk] = useState(false);
  const [sex, setSex] = useState<Sex | null>(null);
  /** Date of birth as typed: up to eight digits, DDMMYYYY. */
  const [dob, setDob] = useState('');
  const [country, setCountry] = useState<string | null>(guessCountry);
  const [unitSystem, setUnitSystem] = useState<UnitSystem>('metric');
  const [heightCm, setHeightCm] = useState('');
  const [heightFt, setHeightFt] = useState('');
  const [heightIn, setHeightIn] = useState('');
  const [weight, setWeight] = useState('');
  const [activityLevel, setActivityLevel] = useState<ActivityLevel | null>(null);
  const [goalType, setGoalType] = useState<GoalType | null>(null);
  const [targetWeight, setTargetWeight] = useState('');
  const [pace, setPace] = useState(0.5);
  const [dietPreference, setDietPreference] = useState<DietPreference>('no_preference');
  const [allergies, setAllergies] = useState<Allergen[]>([]);
  const [healthConditions, setHealthConditions] = useState<HealthConditions>({});
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [mealsPerDay, setMealsPerDay] = useState('3');
  const [challenges, setChallenges] = useState<string[]>([]);
  const [healthHabits, setHealthHabits] = useState<string[]>([]);
  /** Null until the user changes it; the suggestion from their details is used meanwhile. */
  const [waterMl, setWaterMl] = useState<number | null>(null);

  const dateOfBirth = dateFromDigits(dob);
  const age = dateOfBirth ? ageOn(dateOfBirth) : null;
  const dobError =
    dob.length < 8
      ? null
      : age === null
        ? 'That is not a real date. Check the day and the month.'
        : age < MIN_AGE
          ? say('You need to be at least 18 to use GetFit 360.', 'They need to be at least 18 to use GetFit 360.')
          : age > 100
            ? 'Enter a valid date of birth.'
            : null;
  const region = countryOf(country)?.region ?? null;

  const height =
    unitSystem === 'metric'
      ? parseNumber(heightCm)
      : parseNumber(heightFt) !== null
        ? Math.round(((parseNumber(heightFt) ?? 0) * 12 + (parseNumber(heightIn) ?? 0)) * 2.54 * 10) / 10
        : null;
  const weightKg = parseNumber(weight) !== null ? displayToKg(parseNumber(weight)!, unitSystem) : null;
  const targetWeightKg = parseNumber(targetWeight) !== null ? displayToKg(parseNumber(targetWeight)!, unitSystem) : null;

  const heightOk = height !== null && height >= MIN_HEIGHT_CM && height <= MAX_HEIGHT_CM;
  const weightOk = weightKg !== null && weightKg >= MIN_WEIGHT_KG && weightKg <= MAX_WEIGHT_KG;

  // The goal that suits the user's body, and the weights a target may be.
  const body =
    heightOk && weightOk && age !== null
      ? bodyMass({ weightKg: weightKg!, heightCm: height!, age, ageMonths: ageMonthsOn(dateOfBirth!), sex, region })
      : null;
  const limits = body && goalType && goalType !== 'maintain' ? targetLimits(goalType, weightKg!, body, height!) : null;
  const targetOk =
    goalType === 'maintain' ||
    (limits !== null && targetWeightKg !== null && targetWeightKg >= limits.minKg && targetWeightKg <= limits.maxKg);
  const suggestedKg = body && goalType && goalType !== 'maintain' ? realisticTarget(goalType, weightKg!, body, height!) : null;
  // A bulk has no pace to pick: what it adds in a week follows from eating 15% over what is burned.
  const bulkPace =
    sex && age !== null && heightOk && weightOk && activityLevel
      ? bulkWeeklyGainKg(dailyEnergyKcal({ sex, age, heightCm: height!, weightKg: weightKg!, activityLevel }))
      : 0.35;
  const weeklyKg = goalType === 'bulk' ? bulkPace : pace;

  /** Changing units keeps what was typed, said in the new units: 70 kg becomes 154.3 lb, 170 cm becomes 5 ft 7 in. */
  function changeUnits(next: UnitSystem) {
    if (next === unitSystem) return;
    const inNew = (text: string) => {
      const typed = parseNumber(text);
      return typed === null ? text : String(kgToDisplay(displayToKg(typed, unitSystem), next));
    };
    setWeight(inNew(weight));
    setTargetWeight(inNew(targetWeight));
    if (next === 'imperial') {
      const cm = parseNumber(heightCm);
      if (cm !== null) {
        const inches = Math.round(cmToDisplay(cm, 'imperial'));
        setHeightFt(String(Math.floor(inches / 12)));
        setHeightIn(String(inches % 12));
      }
    } else {
      const feet = parseNumber(heightFt);
      if (feet !== null) setHeightCm(String(Math.round(displayToCm(feet * 12 + (parseNumber(heightIn) ?? 0), 'imperial'))));
    }
    setUnitSystem(next);
  }

  /** A weight in the user's units, e.g. "68.5 kg". */
  const w = (kg: number) => `${kgToDisplay(kg, unitSystem)} ${weightUnit(unitSystem)}`;

  function chooseGoal(next: GoalType) {
    setGoalType(next);
    // Starts from the weight worked out for them; a target typed for another goal no longer fits.
    const start = body && next !== 'maintain' ? realisticTarget(next, weightKg!, body, height!) : null;
    setTargetWeight(start !== null ? String(kgToDisplay(start, unitSystem)) : '');
  }

  // Shown under a field once something outside the limits has been typed.
  const weightRange = `Enter a weight between ${Math.ceil(kgToDisplay(MIN_WEIGHT_KG, unitSystem))} and ${Math.floor(kgToDisplay(MAX_WEIGHT_KG, unitSystem))} ${weightUnit(unitSystem)}.`;
  const heightRange =
    unitSystem === 'metric'
      ? `Enter a height between ${MIN_HEIGHT_CM} and ${MAX_HEIGHT_CM} cm.`
      : 'Enter a height between 3 ft 4 in and 8 ft 2 in.';
  const heightTyped = unitSystem === 'metric' ? heightCm.trim() !== '' : heightFt.trim() !== '';

  const suggestedMl =
    sex && age !== null && heightOk && weightOk && activityLevel
      ? suggestedWaterMl(dailyEnergyKcal({ sex, age, heightCm: height!, weightKg: weightKg!, activityLevel }))
      : DEFAULT_WATER_ML;
  const waterGoalMl = waterMl ?? suggestedMl;

  const current = steps[step];
  const canContinue: Record<Step, boolean> = {
    name: usernameOk,
    about: sex !== null && age !== null && age >= MIN_AGE && age <= 100 && country !== null,
    body: heightOk && weightOk,
    activity: activityLevel !== null,
    goal: goalType !== null && targetOk,
    priorities: true,
    diet: true,
    health: true,
    cuisine: true,
    habits: true,
    plan: true,
  };

  const targets =
    !sex || age === null || !heightOk || !weightOk || !activityLevel || !goalType
      ? null
      : calculateTargets({
          sex,
          age,
          heightCm: height!,
          weightKg: weightKg!,
          activityLevel,
          goalType,
          weeklyPaceKg: goalType === 'maintain' ? 0 : pace,
        });

  /** Leaves the username question, keeping the name for the user first. */
  async function claimAndContinue() {
    const name = username.trim();
    if (!onClaimUsername || name === claimed) return setStep(step + 1);
    setSaving(true);
    setClaimError(null);
    try {
      await onClaimUsername(name);
      setClaimed(name);
      setStep(step + 1);
    } catch (err) {
      setClaimError(err);
    } finally {
      setSaving(false);
    }
  }

  /** Saves the answers. The user's own account is made only once they have agreed to the terms; a dietitian answering for a client cannot agree for them. */
  async function finish(acceptedTerms: boolean) {
    setSaving(true);
    setSaveError(null);
    try {
      await onSubmit(acceptedTerms ? { ...answers(), acceptedTerms: true } : answers());
      setConsentOpen(false);
      // Whoever opened the flow moves on from here.
    } catch (err) {
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  }

  function answers(): OnboardingInput {
    return {
      ...(forClient ? {} : { username: username.trim() }),
      dateOfBirth: dateOfBirth!,
      sex: sex!,
      heightCm: height!,
      weightKg: weightKg!,
      activityLevel: activityLevel!,
      dietPreference,
      allergies,
      healthConditions,
      unitSystem,
      timezone: deviceTimezone(),
      answers: { mealsPerDay, challenges, cuisines, healthHabits, ...(country ? { country } : {}) },
      waterGoalMl,
      // Targets are left out so the server calculates and owns them.
      goal: {
        goalType: goalType!,
        targetWeightKg: goalType === 'maintain' ? null : targetWeightKg,
        weeklyPaceKg: goalType === 'maintain' ? null : pace,
      },
    };
  }

  const isLast = step === steps.length - 1;
  const firstName = forClient ? forClient.name : username.trim();

  return (
    <Screen
      nav={step === 0 && !onExit ? 'none' : 'back'}
      title={forClient ? `For ${forClient.name}` : ''}
      // Each step opens at its top, wherever the last one was scrolled to.
      scrollResetKey={step}
      onNav={() => (step === 0 ? onExit?.() : setStep(step - 1))}
      footer={
        <>
          <Button
            title={isLast ? say('Start tracking', 'Save their profile') : 'Continue'}
            disabled={!canContinue[current]}
            loading={saving}
            onPress={() => (isLast ? (forClient ? finish(false) : (setSaveError(null), setConsentOpen(true))) : current === 'name' ? claimAndContinue() : setStep(step + 1))}
          />
          {step === 0 && onSignOut && (
            <Button
              title="Signed in with the wrong account? Sign out"
              variant="ghost"
              small
              onPress={async () => {
                if (await ask('Sign out?', 'You can sign in again with another email, phone number or Google account.', 'Sign out', 'Stay')) onSignOut();
              }}
            />
          )}
        </>
      }
    >
      <View style={[styles.progress, { backgroundColor: c.track }]} accessibilityLabel={`Step ${step + 1} of ${steps.length}`}>
        <View style={{ width: `${((step + 1) / steps.length) * 100}%`, backgroundColor: c.brand, height: 4, borderRadius: 2 }} />
      </View>

      {current === 'name' && (
        <>
          <Heading title="Pick a username" hint="It is yours alone, and what others see. You can change it later, and add your name in your profile." />
          <UsernameField
            value={username}
            onChange={name => {
              setUsername(name);
              setClaimError(null);
            }}
            onOk={setUsernameOk}
          />
          <InlineError error={claimError} />
        </>
      )}

      {current === 'about' && (
        <>
          <Heading
            title={say(`Nice to meet you, ${firstName}`, `About ${firstName}`)}
            hint={say('These go into the formula that estimates how much energy you use.', 'These go into the formula that estimates how much energy they use.')}
          />
          <T v="label" color="textMuted">
            Sex
          </T>
          <Segmented options={SEXES} value={sex ?? ('' as Sex)} onChange={setSex} />
          <T v="label" color="textMuted">
            Date of birth
          </T>
          <DateOfBirthField value={dob} onChange={setDob} error={dobError} />
          <T v="label" color="textMuted">
            Country
          </T>
          <CountryPicker value={country} onChange={setCountry} />
        </>
      )}

      {current === 'body' && (
        <>
          <Heading
            title={say('Your height and weight', `${firstName}'s height and weight`)}
            hint={say('Your current weight becomes the first point on your progress chart.', 'Their current weight becomes the first point on their progress chart.')}
          />
          <Segmented
            value={unitSystem}
            onChange={changeUnits}
            options={[
              { value: 'metric', label: 'kg / cm' },
              { value: 'imperial', label: 'lb / ft' },
            ]}
          />
          {unitSystem === 'metric' ? (
            <Field
              label="Height"
              value={heightCm}
              onChangeText={setHeightCm}
              placeholder="170"
              keyboardType="decimal-pad"
              suffix="cm"
              error={heightTyped && !heightOk ? heightRange : null}
            />
          ) : (
            <View style={styles.inline}>
              <View style={{ flex: 1 }}>
                <Field label="Height" value={heightFt} onChangeText={setHeightFt} placeholder="5" keyboardType="number-pad" suffix="ft" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label=" " value={heightIn} onChangeText={setHeightIn} placeholder="7" keyboardType="number-pad" suffix="in" accessibilityLabel="Inches" />
              </View>
            </View>
          )}
          {unitSystem === 'imperial' && heightTyped && !heightOk && <InlineError error={heightRange} />}
          <Field
            label="Current weight"
            value={weight}
            onChangeText={setWeight}
            placeholder={unitSystem === 'metric' ? '70' : '155'}
            keyboardType="decimal-pad"
            suffix={weightUnit(unitSystem)}
            error={weight.trim() !== '' && !weightOk ? weightRange : null}
          />
        </>
      )}

      {current === 'activity' && (
        <>
          <Heading title={say('How active are you?', `How active is ${firstName}?`)} hint="Think of a typical week." />
          {ACTIVITY_LEVELS.map(a => (
            <Choice
              key={a.value}
              title={a.label}
              subtitle={a.hint}
              selected={activityLevel === a.value}
              onPress={() => setActivityLevel(a.value)}
              trailing={<ActivityIcon level={a.value} selected={activityLevel === a.value} />}
            />
          ))}
        </>
      )}

      {current === 'goal' && body && (
        <>
          <Heading
            title={say("What's your goal?", `What is ${firstName}'s goal?`)}
            hint={say('We suggest one from your height and weight. The choice is yours.', 'We suggest one from their height and weight. The choice is yours to make with them.')}
          />
          {/* Bulking up is for adults. */}
          {GOAL_TYPES.filter(g => g.value !== 'bulk' || (age !== null && age >= BULK_MIN_AGE)).map(g => (
            <React.Fragment key={g.value}>
              <Choice
                title={g.label}
                subtitle={g.hint}
                icon={g.icon}
                badge={g.value === body.recommended ? 'Recommended' : undefined}
                selected={goalType === g.value}
                onPress={() => chooseGoal(g.value)}
              />
              {/* What the chosen goal asks for next opens right under it, tied to it by the line down its side. */}
              {goalType === g.value && g.value !== 'maintain' && (
                <View style={[styles.goalDetail, { borderLeftColor: c.brand }]}>
                {goalType && goalType !== 'maintain' && !limits && (
                  <InlineError
                    error={say(
                      'You are already below the healthy range for your height, so the app will not set a target to lose more. Choose to maintain or gain weight instead.',
                      'They are already below the healthy range for their height, so the app will not set a target to lose more. Choose to maintain or gain weight instead.',
                    )}
                  />
                )}
                {goalType && goalType !== 'maintain' && limits && (
                  <>
                    <Field
                      label="Target weight"
                      value={targetWeight}
                      onChangeText={setTargetWeight}
                      keyboardType="decimal-pad"
                      suffix={weightUnit(unitSystem)}
                      error={
                        targetWeightKg !== null && !targetOk
                          ? `Enter a weight between ${kgToDisplay(limits.minKg, unitSystem)} and ${w(limits.maxKg)}. ${
                              goalType === 'lose'
                                ? `That is from the lowest healthy weight for ${your} height up to just under ${your} ${w(weightKg!)}.`
                                : `That is from just over ${your} ${w(weightKg!)} up to the most that is healthy for ${your} height.`
                            }`
                          : null
                      }
                    />
                    {suggestedKg !== null && (
                      <Card style={{ gap: 8 }}>
                        <View style={styles.cardHead}>
                          <Ionicons name="flag-outline" size={18} color={c.brand} />
                          <T v="strong" style={{ flex: 1 }}>
                            A realistic goal: {w(suggestedKg)}
                          </T>
                        </View>
                        <T v="small" color="textMuted">
                          {goalType === 'lose'
                            ? suggestedKg > body.maxKg
                              ? `That is ${w(weightKg! - suggestedKg)} less, ${body.minor ? `a twentieth of ${your} weight: a gentle first goal while still growing` : `a tenth of ${your} weight. It is what doctors set as a first goal, and it already brings most of the health benefit`}. The healthy range (up to ${w(body.maxKg)}) can come after.`
                              : `That is ${w(weightKg! - suggestedKg)} less, and inside the healthy range for ${your} height.`
                            : suggestedKg < body.minKg
                              ? `That is ${w(suggestedKg - weightKg!)} more, a tenth of ${your} weight: a good first goal. The healthy range (from ${w(body.minKg)}) can come after.`
                              : `That is ${w(suggestedKg - weightKg!)} more${body.band === 'under' ? `, which brings ${say('you', 'them')} into the healthy range for ${your} height` : ''}.`}
                        </T>
                        {targetWeightKg !== suggestedKg && (
                          <Button
                            title={`Use ${w(suggestedKg)}`}
                            variant="secondary"
                            small
                            onPress={() => setTargetWeight(String(kgToDisplay(suggestedKg, unitSystem)))}
                            style={{ alignSelf: 'flex-start' }}
                          />
                        )}
                      </Card>
                    )}
                    {goalType === 'bulk' ? (
                      <Card style={{ gap: 8 }}>
                        <View style={styles.cardHead}>
                          <Ionicons name="barbell-outline" size={18} color={c.brand} />
                          <T v="strong" style={{ flex: 1 }}>
                            How bulking up works
                          </T>
                        </View>
                        <T v="small" color="textMuted">
                          {say(
                            'For building muscle with weight training. You eat 15% over what you burn, with 2 g of protein and 1 g of fat for each kg you weigh, and the rest from carbs to fuel training.',
                            'For building muscle with weight training. They eat 15% over what they burn, with 2 g of protein and 1 g of fat for each kg they weigh, and the rest from carbs to fuel training.',
                          )}
                        </T>
                        <T v="small" color="textMuted" num>
                          That is about {bulkPace} kg ({fmt(bulkPace / 0.4536, 1)} lb) a week
                          {targetOk && targetWeightKg !== null ? `, so around ${weeksLabel(Math.abs(weightKg! - targetWeightKg) / bulkPace)} to reach ${w(targetWeightKg)}` : ''}. Gaining faster than this adds fat, not more muscle.
                        </T>
                        <T v="small" color="textMuted">
                          {say(
                            'It only builds muscle if you lift: without training, the extra food is stored as fat. If you have kidney disease, ask your doctor before eating this much protein.',
                            'It only builds muscle if they lift: without training, the extra food is stored as fat. With kidney disease, their doctor should be asked before they eat this much protein.',
                          )}
                        </T>
                      </Card>
                    ) : (
                      <>
                        <T v="label" color="textMuted">
                          Pace
                        </T>
                        <Segmented
                          value={String(pace)}
                          onChange={v => setPace(Number(v))}
                          options={PACES.map(p => ({ value: String(p.value), label: p.label }))}
                        />
                        <T v="small" color="textMuted">
                          About {pace} kg ({fmt(pace / 0.4536, 1)} lb) a week
                          {targetOk && targetWeightKg !== null
                            ? `, so around ${weeksLabel(Math.abs(weightKg! - targetWeightKg) / pace)} to reach ${w(targetWeightKg)}.`
                            : '.'}
                        </T>
                      </>
                    )}
                  </>
                )}
                </View>
              )}
            </React.Fragment>
          ))}

          {/* The reasoning behind the suggestion. A tinted note at the foot of the step, so it is
              not taken for one more goal to choose. */}
          <View style={[styles.why, { backgroundColor: c.brandSoft }]}>
            <View style={styles.cardHead}>
              <Ionicons name="information-circle" size={18} color={c.brand} />
              <T v="caption" color="brand" style={styles.whyTitle}>
                WHY WE SUGGEST “{GOAL_TYPES.find(g => g.value === body.recommended)!.label.toUpperCase()}”
              </T>
            </View>
            <T v="small">
              {body.minor && !body.growthChart
                ? say(
                    'You are under 18 and still growing, so keeping your weight steady is the safe goal.',
                    'They are under 18 and still growing, so keeping their weight steady is the safe goal.',
                  )
                : `${body.growthChart ? `For a ${age}-year-old ${sex === 'male' ? 'boy' : 'girl'}, ${your}` : say('Your', 'Their')} weight is ${body.band === 'healthy' ? 'in' : body.band === 'under' ? 'below' : 'above'} the healthy range for ${your} height (${kgToDisplay(body.minKg, unitSystem)} to ${w(body.maxKg)}).${
                    body.growthChart && body.band === 'over'
                      ? say(' You are still growing, so holding your weight steady lets you grow into it.', ' They are still growing, so holding their weight steady lets them grow into it.')
                      : body.growthChart && body.band === 'obese'
                        ? ' While still growing, a slow and gentle loss is the safe way.'
                        : ''
                  }`}
            </T>
            <View style={styles.whyFacts}>
              {/* Under 18 the range is the growth chart's for their age and sex; without one, no range is shown. */}
              <Fact label={say('Your BMI', 'Their BMI')} value={body.bmi.toFixed(1)} note={body.minor && !body.growthChart ? undefined : BAND_LABEL[body.band]} />
              {(!body.minor || body.growthChart) && (
                <Fact
                  label="Healthy BMI"
                  value={`${body.minBmi} to ${body.maxBmi}`}
                  note={body.growthChart ? `at ${age}, for a ${sex === 'male' ? 'boy' : 'girl'}` : 'for an adult'}
                />
              )}
            </View>
          </View>
        </>
      )}

      {current === 'priorities' && goalType && (
        <>
          <Heading
            title={say('Which health habits matter most to you?', `Which health habits matter most to ${firstName}?`)}
            hint="Pick as many as you like. You can skip this."
          />
          {[
            { title: say('Recommended for you', 'Recommended for them'), habits: HEALTH_HABITS.filter(h => RECOMMENDED_HABITS[goalType].includes(h.value)) },
            { title: 'More healthy habits', habits: HEALTH_HABITS.filter(h => !RECOMMENDED_HABITS[goalType].includes(h.value)) },
          ].map(group => (
            <View key={group.title} style={{ gap: 10 }}>
              <T v="label" color="textMuted">
                {group.title}
              </T>
              <View style={styles.chips}>
                {group.habits.map(habit => {
                  const selected = healthHabits.includes(habit.value);
                  return (
                    <Pressable
                      key={habit.value}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      onPress={() => {
                        tap();
                        setHealthHabits(prev => (selected ? prev.filter(v => v !== habit.value) : [...prev, habit.value]));
                      }}
                      style={[
                        styles.chip,
                        { backgroundColor: selected ? c.brandSoft : c.surface, borderColor: selected ? c.brand : c.border },
                      ]}
                    >
                      <T v="label" color={selected ? 'brand' : 'text'} center numberOfLines={2}>
                        {habit.label}
                      </T>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
        </>
      )}

      {current === 'diet' && (
        <>
          <Heading title={say('How do you eat?', `How does ${firstName} eat?`)} hint="Used to tailor suggestions. Skip it if none apply." />
          {DIETS.map(d => (
            <Choice key={d.value} title={d.label} selected={dietPreference === d.value} onPress={() => setDietPreference(d.value)} />
          ))}
        </>
      )}

      {current === 'health' && (
        <>
          <Heading
            title={say('Allergies and health', `${firstName}'s allergies and health`)}
            hint={`So we can warn ${say('you', 'them')} before logging food that may not suit ${say('you', 'them')}. Skip it if none apply.`}
          />
          <T v="label" color="textMuted">
            {say('Any food allergies?', 'Any food allergies?')}
          </T>
          <AllergyChips value={allergies} onChange={setAllergies} />
          <T v="label" color="textMuted" style={{ marginTop: 8 }}>
            {say('Your levels, as your doctor last told you', 'Their levels, as their doctor last told them')}
          </T>
          <HealthLevels value={healthConditions} onChange={setHealthConditions} />
          <T v="caption" color="textFaint">
            Used only to point things out when logging food. It is not medical advice: follow {your} doctor&apos;s.
          </T>
        </>
      )}

      {current === 'cuisine' && (
        <>
          <Heading
            title={say('Which cuisines do you prefer?', `Which cuisines does ${firstName} prefer?`)}
            hint={`Pick as many as you like. It helps us suggest meals ${say('you', 'they')} would actually eat.${countryOf(country) ? ` The ones most eaten in ${countryOf(country)!.name} come first.` : ''}`}
          />
          {cuisinesFor(region).map(cuisine => (
            <Choice
              key={cuisine.value}
              title={cuisine.label}
              subtitle={`e.g. ${cuisine.examples}`}
              selected={cuisines.includes(cuisine.value)}
              onPress={() =>
                setCuisines(prev => (prev.includes(cuisine.value) ? prev.filter(v => v !== cuisine.value) : [...prev, cuisine.value]))
              }
            />
          ))}
        </>
      )}

      {current === 'habits' && (
        <>
          <Heading title="A few habits" hint={`So the app can point out what matters for ${say('you', 'them')}. Pick any that apply.`} />
          <T v="label" color="textMuted">
            Meals on a normal day
          </T>
          <View style={styles.mealCounts} accessibilityRole="radiogroup">
            {MEALS_PER_DAY.map(count => {
              const selected = mealsPerDay === count;
              return (
                <Pressable
                  key={count}
                  accessibilityRole="radio"
                  accessibilityLabel={`${count} meals`}
                  accessibilityState={{ selected }}
                  onPress={() => {
                    tap();
                    setMealsPerDay(count);
                  }}
                  style={[
                    styles.mealCount,
                    { backgroundColor: selected ? c.brand : c.surface, borderColor: selected ? c.brand : c.border },
                  ]}
                >
                  <T v="h2" num center style={[styles.fill, { color: selected ? c.onBrand : c.text }]}>
                    {count}
                  </T>
                </Pressable>
              );
            })}
          </View>
          <T v="label" color="textMuted">
            What gets in the way?
          </T>
          <View style={styles.chips}>
            {CHALLENGES.map(ch => {
              const selected = challenges.includes(ch.value);
              return (
                <Pressable
                  key={ch.value}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  onPress={() => {
                    tap();
                    setChallenges(prev => (selected ? prev.filter(v => v !== ch.value) : [...prev, ch.value]));
                  }}
                  style={[
                    styles.chip,
                    { backgroundColor: selected ? c.brandSoft : c.surface, borderColor: selected ? c.brand : c.border },
                  ]}
                >
                  <T v="label" color={selected ? 'brand' : 'text'} center numberOfLines={2} style={styles.fill}>
                    {ch.label}
                  </T>
                </Pressable>
              );
            })}
          </View>
          <Card style={{ gap: 12 }}>
            <T v="strong">Daily water goal</T>
            <View style={styles.waterOptions} accessibilityRole="radiogroup">
              {WATER_OPTIONS_ML.map(ml => {
                const selected = waterGoalMl === ml;
                const suggested = ml === suggestedMl;
                return (
                  <Pressable
                    key={ml}
                    accessibilityRole="radio"
                    accessibilityLabel={`${ml / 1000} litres${suggested ? `, suggested from ${your} details` : ''}`}
                    accessibilityState={{ selected }}
                    onPress={() => {
                      tap();
                      setWaterMl(ml);
                    }}
                    style={[
                      styles.waterOption,
                      { backgroundColor: selected ? c.brand : c.surfaceAlt, borderColor: selected ? c.brand : c.border },
                    ]}
                  >
                    <T v="strong" num center style={[styles.fill, { color: selected ? c.onBrand : c.text }]}>
                      {ml / 1000} L
                    </T>
                    {suggested && (
                      <T v="caption" center style={[styles.fill, { color: selected ? c.onBrand : c.brand }]}>
                        Suggested
                      </T>
                    )}
                  </Pressable>
                );
              })}
            </View>
            <View style={[styles.glasses, { backgroundColor: c.surfaceAlt }]}>
              <MaterialCommunityIcons name="cup-water" size={22} color={c.carbs} />
              <T v="small" num style={{ flex: 1 }}>
                About {Math.round(waterGoalMl / GLASS_ML)} glasses a day
              </T>
              <T v="caption" color="textMuted">
                {GLASS_ML} ml each
              </T>
            </View>
          </Card>
        </>
      )}

      {current === 'plan' && targets && (
        <>
          <Heading
            title={say('Your daily goals', `${firstName}'s daily goals`)}
            hint={say('Worked out from your details. You can adjust any number later in Goals.', 'Worked out from their details. You can adjust any number later from their page.')}
          />
          <Card style={{ alignItems: 'center', gap: 2, paddingVertical: 28 }}>
            <T v="display" num style={{ fontSize: 52, lineHeight: 58 }}>
              {fmt(targets.caloriesKcal)}
            </T>
            <T color="textMuted">calories a day</T>
          </Card>
          <View style={styles.inline}>
            <MacroTile label="Protein" grams={targets.proteinG} color={c.protein} />
            <MacroTile label="Carbs" grams={targets.carbsG} color={c.carbs} />
            <MacroTile label="Fat" grams={targets.fatG} color={c.fat} />
          </View>
          <Card style={styles.fibre}>
            <View style={{ width: 20, height: 4, borderRadius: 2, backgroundColor: c.fiber }} />
            <T v="strong" num>
              {fmt(targets.fiberG ?? 0)} g fibre
            </T>
            <T v="small" color="textMuted" style={{ flex: 1 }}>
              a day, from vegetables, fruit, dal and whole grains
            </T>
          </Card>
          {/* Which way the weight is to go, as well as where to: "74 kg" alone does not say. */}
          {goalType === 'maintain' && (
            <T v="small" color="textMuted" center num>
              Goal: maintain {your} weight at {w(weightKg!)}.
            </T>
          )}
          {goalType && goalType !== 'maintain' && targetWeightKg !== null && (
            <T v="small" color="textMuted" center num>
              Goal: {goalType === 'bulk' ? 'bulk up by' : goalType} {w(Math.abs(weightKg! - targetWeightKg))} to reach {w(targetWeightKg)}, around{' '}
              {weeksLabel(Math.abs(weightKg! - targetWeightKg) / weeklyKg)} at this pace.
            </T>
          )}
          <View style={[styles.together, { backgroundColor: c.brand }]}>
            <View style={[styles.togetherLogo, { backgroundColor: c.onBrand }]}>
              <Ionicons name="leaf" size={24} color={c.brand} />
            </View>
            <T v="h2" center style={{ color: c.onBrand }}>
              {forClient ? `${firstName} is ready to start` : "It's not just you this time. It's us."}
            </T>
            <T v="small" center style={{ color: c.onBrand, opacity: 0.9 }}>
              {forClient
                ? 'When they sign in with their email, they land straight on their home page with these goals.'
                : `One meal at a time, ${firstName}. We will be with you at every one of them.`}
            </T>
          </View>
          <InlineError error={saveError} />
        </>
      )}

      {!forClient && (
        <TermsConsentSheet visible={consentOpen} onClose={() => setConsentOpen(false)} onAgree={() => finish(true)} saving={saving} error={saveError} />
      )}
    </Screen>
  );
}

function Heading({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={{ gap: 6, marginTop: 8 }}>
      <T v="title">{title}</T>
      {hint && <T color="textMuted">{hint}</T>}
    </View>
  );
}

/** One number of the calculation, on a tile of its own: what it is, the number, and a word on it. */
function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  const { c } = useTheme();
  return (
    <View style={[styles.fact, { backgroundColor: c.surface }]}>
      <T v="caption" color="textMuted">
        {label}
      </T>
      <T v="h2" num>
        {value}
      </T>
      {note && (
        <T v="caption" color="textMuted">
          {note}
        </T>
      )}
    </View>
  );
}

/** "6 weeks", "5 months": how long a goal takes, said the way people say it. */
function weeksLabel(weeks: number): string {
  const n = Math.max(1, Math.ceil(weeks));
  if (n <= 12) return n === 1 ? '1 week' : `${n} weeks`;
  const months = Math.round(n / 4.345);
  return months >= 24 ? `${Math.round(months / 12)} years` : `${months} months`;
}

function MacroTile({ label, grams, color }: { label: string; grams: number; color: string }) {
  return (
    <Card style={{ flex: 1, gap: 4 }}>
      <View style={{ width: 20, height: 4, borderRadius: 2, backgroundColor: color }} />
      <T v="h2" num>
        {fmt(grams)} g
      </T>
      <T v="small" color="textMuted">
        {label}
      </T>
    </Card>
  );
}

const styles = StyleSheet.create({
  progress: { height: 4, borderRadius: 2, overflow: 'hidden' },
  inline: { flexDirection: 'row', gap: 10 },
  fibre: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  // Two to a row, every one the same size, so the list reads as a grid.
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  chip: {
    width: '48.5%',
    minHeight: 52,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  goalDetail: { gap: 16, marginLeft: 10, paddingLeft: 14, borderLeftWidth: 2 },
  // Set a little apart from what is chosen above it.
  why: { borderRadius: 20, padding: 16, gap: 12, marginTop: 12 },
  whyTitle: { flex: 1, letterSpacing: 0.8 },
  whyFacts: { flexDirection: 'row', gap: 10 },
  fact: { flex: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, gap: 2 },
  glasses: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, paddingHorizontal: 12, minHeight: 44 },
  // Set apart from the goals above it.
  together: { borderRadius: 24, padding: 24, alignItems: 'center', gap: 10, marginTop: 20 },
  togetherLogo: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  // Text inside a tile takes the tile's whole width, so no word of it is cut off.
  fill: { alignSelf: 'stretch' },
  mealCounts: { flexDirection: 'row', gap: 10 },
  mealCount: { flex: 1, minHeight: 54, borderRadius: 27, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  // Three to a row.
  waterOptions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  waterOption: {
    width: '31.5%',
    minHeight: 58,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
