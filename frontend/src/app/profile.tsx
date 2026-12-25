import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { api } from '@/api/client';
import { errorMessage } from '@/api/errors';
import type { ActivityLevel, Allergen, DietPreference, HealthConditions, Profile, Sex, UnitSystem } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/Button';
import { AllergyChips, HealthLevels } from '@/components/HealthFields';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Choice, Field, InlineError, Loading, Row, Segmented } from '@/components/ui';
import { UsernameField } from '@/components/UsernameField';
import { useUpdateProfile } from '@/hooks/queries';
import { confirm } from '@/lib/confirm';
import { ageOn, deviceTimezone, isValidYmd } from '@/lib/dates';
import { ACTIVITY_LEVELS, DIETS, MIN_AGE, SEXES } from '@/lib/meals';
import { toast } from '@/lib/toast';
import { cmToDisplay, displayToCm, heightUnit, parseNumber } from '@/lib/units';
import { goBack } from '@/lib/nav';

export default function ProfileScreen() {
  const { profile } = useAuth();
  // The form starts from the saved profile, so it is built only once that has loaded.
  if (!profile) {
    return (
      <Screen nav="back" title="Profile">
        <Loading shape="form" />
      </Screen>
    );
  }
  return <ProfileForm profile={profile} />;
}

/**
 * The email address and phone number the account can sign in with. An email, once there, is
 * fixed: it can be added to an account that has none, but not changed. The phone number can
 * be added or changed, with a code sent to it.
 */
function SignInDetails() {
  const { user } = useAuth();
  // Only what the server can send a code to is offered (same answer the sign-in screen uses).
  const methods = useQuery({
    queryKey: ['auth', 'methods'],
    queryFn: () => api.get<{ methods: string[] }>('/auth/methods', { auth: false }),
    // Changes only with the server's own setup.
    staleTime: 60 * 60_000,
  });
  const enabled = methods.data?.methods ?? [];
  const open = (channel: 'email' | 'phone') => router.push({ pathname: '/contact', params: { channel } });

  return (
    <>
      <T v="h2" style={{ marginTop: 8 }}>
        Sign-in details
      </T>
      <Card style={{ paddingVertical: 4 }}>
        <Row
          icon="mail-outline"
          title="Email"
          value={user?.email ?? (enabled.includes('email') ? 'Add' : 'Not added')}
          onPress={!user?.email && enabled.includes('email') ? () => open('email') : undefined}
        />
        <Row
          icon="call-outline"
          title="Phone"
          value={user?.phone ?? (enabled.includes('phone') ? 'Add' : 'Not added')}
          onPress={enabled.includes('phone') ? () => open('phone') : undefined}
          last
        />
      </Card>
      <T v="small" color="textMuted">
        {user?.email
          ? 'You can sign in with either one. Your email cannot be changed; adding or changing a phone number needs a code sent to it.'
          : 'You can sign in with either one. Adding one needs a code sent to it, and an email cannot be changed once added.'}
      </T>
    </>
  );
}

/** Closing the account: the last thing on the page, well away from Save. */
function DeleteAccount() {
  const { deleteAccount } = useAuth();

  async function onDeleteAccount() {
    const ok = await confirm(
      'Delete your account?',
      'Your account will be closed and you will be signed out on every device. If you change your mind, sign in again with the same email or phone number to restore it.',
      'Delete account',
    );
    if (!ok) return;
    try {
      await deleteAccount();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <Card style={{ paddingVertical: 4, marginTop: 8 }}>
      <Row icon="trash-outline" title="Delete account" onPress={onDeleteAccount} danger last />
    </Card>
  );
}

function ProfileForm({ profile }: { profile: Profile }) {
  const { keepProfile } = useAuth();
  const update = useUpdateProfile();

  const [firstName, setFirstName] = useState(profile.firstName ?? '');
  const [lastName, setLastName] = useState(profile.lastName ?? '');
  const [username, setUsername] = useState(profile.username ?? '');
  // An account from before usernames may leave it empty; a typed one must be free.
  const [usernameOk, setUsernameOk] = useState(true);
  const [unitSystem, setUnitSystem] = useState<UnitSystem>(profile.unitSystem);
  const [height, setHeight] = useState(profile.heightCm != null ? String(cmToDisplay(profile.heightCm, unitSystem)) : '');
  const [activityLevel, setActivityLevel] = useState<ActivityLevel | null>(profile.activityLevel);
  const [dietPreference, setDietPreference] = useState<DietPreference>(profile.dietPreference);
  const [allergies, setAllergies] = useState<Allergen[]>(profile.allergies ?? []);
  const [healthConditions, setHealthConditions] = useState<HealthConditions>(profile.healthConditions ?? {});

  const [sex, setSex] = useState<Sex | null>(profile.sex);
  const [year, month, day] = (profile.dateOfBirth ?? '--').split('-');
  const [dobDay, setDobDay] = useState(day);
  const [dobMonth, setDobMonth] = useState(month);
  const [dobYear, setDobYear] = useState(year);
  const [timezone, setTimezone] = useState(profile.timezone);

  const heightCm = parseNumber(height) !== null ? displayToCm(parseNumber(height)!, unitSystem) : null;
  const dateOfBirth = `${dobYear}-${dobMonth.padStart(2, '0')}-${dobDay.padStart(2, '0')}`;
  const age = isValidYmd(dateOfBirth) ? ageOn(dateOfBirth) : null;
  const dobValid = age !== null && age >= MIN_AGE && age <= 100;
  const dobTyped = dobYear.length === 4 && dobDay !== '' && dobMonth !== '';
  const valid = (username === '' || usernameOk) && heightCm !== null && heightCm >= 100 && heightCm <= 250 && dobValid;
  const deviceZone = deviceTimezone();

  function changeUnits(next: UnitSystem) {
    // Keep the same height, shown in the new unit.
    if (heightCm !== null) setHeight(String(cmToDisplay(heightCm, next)));
    setUnitSystem(next);
  }

  async function save() {
    try {
      const saved = await update.mutateAsync({
        // Optional: an empty box means no name.
        firstName: firstName.trim() || null,
        lastName: lastName.trim() || null,
        // Only ever set, never changed.
        ...(!profile.username && username.trim() && { username: username.trim() }),
        unitSystem,
        heightCm: heightCm!,
        dietPreference,
        allergies,
        healthConditions,
        dateOfBirth,
        timezone,
        ...(sex && { sex }),
        ...(activityLevel && { activityLevel }),
      });
      keepProfile(saved);
      toast('Profile saved');
      goBack();
    } catch {
      // Shown below from the mutation state.
    }
  }

  return (
    <Screen
      nav="back"
      title="Profile"
      footer={<Button title="Save" onPress={save} loading={update.isPending} disabled={!valid} />}
    >
      {/* A username is chosen once. An account from before usernames can still pick one. */}
      {profile.username ? (
        <View style={{ gap: 6 }}>
          <Card style={{ paddingVertical: 4 }}>
            <Row icon="at-outline" title="Username" value={profile.username} last />
          </Card>
          <T v="caption" color="textMuted">
            Your username cannot be changed.
          </T>
        </View>
      ) : (
        <UsernameField value={username} onChange={setUsername} onOk={setUsernameOk} current={profile.username} />
      )}
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Field label="First name (optional)" value={firstName} onChangeText={setFirstName} autoCapitalize="words" maxLength={50} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Last name (optional)" value={lastName} onChangeText={setLastName} autoCapitalize="words" maxLength={50} />
        </View>
      </View>

      <T v="label" color="textMuted">
        Sex
      </T>
      <Segmented options={SEXES} value={sex ?? ('' as Sex)} onChange={setSex} />

      <T v="label" color="textMuted">
        Date of birth
      </T>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field value={dobDay} onChangeText={t => setDobDay(t.replace(/\D/g, ''))} placeholder="DD" keyboardType="number-pad" maxLength={2} accessibilityLabel="Day" />
        </View>
        <View style={{ flex: 1 }}>
          <Field value={dobMonth} onChangeText={t => setDobMonth(t.replace(/\D/g, ''))} placeholder="MM" keyboardType="number-pad" maxLength={2} accessibilityLabel="Month" />
        </View>
        <View style={{ flex: 1.4 }}>
          <Field value={dobYear} onChangeText={t => setDobYear(t.replace(/\D/g, ''))} placeholder="YYYY" keyboardType="number-pad" maxLength={4} accessibilityLabel="Year" />
        </View>
      </View>
      {dobTyped && !dobValid && (
        <InlineError error={age !== null && age < MIN_AGE ? 'You need to be at least 18 to use GetFit 360.' : 'Enter a valid date of birth.'} />
      )}

      <T v="label" color="textMuted">
        Units
      </T>
      <Segmented
        value={unitSystem}
        onChange={changeUnits}
        options={[
          { value: 'metric', label: 'kg / cm' },
          { value: 'imperial', label: 'lb / in' },
        ]}
      />

      <Field
        label="Height"
        value={height}
        onChangeText={setHeight}
        keyboardType="decimal-pad"
        suffix={heightUnit(unitSystem)}
        error={
          height.trim() !== '' && (heightCm === null || heightCm < 100 || heightCm > 250)
            ? `Enter a height between ${Math.ceil(cmToDisplay(100, unitSystem))} and ${Math.floor(cmToDisplay(250, unitSystem))} ${heightUnit(unitSystem)}.`
            : null
        }
      />

      <SignInDetails />

      <T v="h2" style={{ marginTop: 8 }}>
        Activity
      </T>
      {ACTIVITY_LEVELS.map(a => (
        <Choice key={a.value} title={a.label} subtitle={a.hint} selected={activityLevel === a.value} onPress={() => setActivityLevel(a.value)} />
      ))}

      <T v="h2" style={{ marginTop: 8 }}>
        Diet
      </T>
      {DIETS.map(d => (
        <Choice key={d.value} title={d.label} selected={dietPreference === d.value} onPress={() => setDietPreference(d.value)} />
      ))}

      <T v="h2" style={{ marginTop: 8 }}>
        Food allergies
      </T>
      <T color="textMuted">We warn you before logging food that may contain these.</T>
      <AllergyChips value={allergies} onChange={setAllergies} />

      <T v="h2" style={{ marginTop: 8 }}>
        Health levels
      </T>
      <T color="textMuted">As your doctor last told you. A high level gets a warning on food that may not suit it.</T>
      <HealthLevels value={healthConditions} onChange={setHealthConditions} />

      <T v="h2" style={{ marginTop: 8 }}>
        Timezone
      </T>
      <T color="textMuted">
        {timezone}. Your days start and end in this timezone.
      </T>
      {timezone !== deviceZone && (
        <Button
          title={`Switch to ${deviceZone}`}
          variant="secondary"
          small
          onPress={() => setTimezone(deviceZone)}
          style={{ alignSelf: 'flex-start' }}
        />
      )}

      <T v="small" color="textMuted">
        Changing your age, sex, height or activity level does not change your targets by itself. Save your goal
        again in Goals to recalculate them.
      </T>

      <InlineError error={update.error} />

      <DeleteAccount />
    </Screen>
  );
}
