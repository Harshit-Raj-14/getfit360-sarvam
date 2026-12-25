import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { InlineError } from '@/components/ui';
import { useTheme } from '@/theme';

export default function Reactivate() {
  const { c } = useTheme();
  const { user, reactivate, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const canReactivate = user?.canReactivate === true;

  async function onReactivate() {
    setBusy(true);
    setError(null);
    try {
      await reactivate();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View style={{ gap: 12, marginTop: 64, marginBottom: 16 }}>
        <Ionicons name="pause-circle" size={56} color={c.brand} />
        <T v="title">{canReactivate ? 'Welcome back' : 'Account suspended'}</T>
        <T color="textMuted">
          {canReactivate
            ? 'You deleted this account earlier. You can restore it, with everything you logged, and pick up where you left off.'
            : 'This account has been suspended. Please contact support for help.'}
        </T>
      </View>
      <InlineError error={error} />
      {canReactivate && <Button title="Restore my account" onPress={onReactivate} loading={busy} />}
      <Button title="Sign out" variant="ghost" onPress={signOut} />
    </Screen>
  );
}
