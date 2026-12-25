import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import type { DeviceSession } from '@/api/types';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, ErrorState, InlineError, Loading } from '@/components/ui';
import { confirm } from '@/lib/confirm';
import { toast } from '@/lib/toast';
import { useTheme } from '@/theme';

const KEY = ['auth', 'sessions'];

const METHODS: Record<DeviceSession['method'], string> = {
  email: 'email code',
  phone: 'phone code',
  google: 'Google',
  apple: 'Apple',
  dev: 'developer sign-in',
};

function deviceName(s: DeviceSession): string {
  if (s.deviceModel) return s.deviceModel;
  if (s.platform === 'ios') return 'iPhone';
  if (s.platform === 'android') return 'Android phone';
  if (s.platform === 'web') return 'Web browser';
  return 'Unknown device';
}

function ago(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 5) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return days === 1 ? 'yesterday' : `${days} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Where the account is signed in, with a way to sign those devices out from here. */
export default function Devices() {
  const { c } = useTheme();
  const qc = useQueryClient();
  // noQueue everywhere: signing a device out "later, when back online" would be a false promise.
  const sessions = useQuery({ queryKey: KEY, queryFn: () => api.get<DeviceSession[]>('/auth/sessions'), staleTime: 0 });

  const signOutOne = useMutation({
    mutationFn: (id: string) => api.delete(`/auth/sessions/${id}`, undefined, { noQueue: true }),
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
    onSuccess: () => toast('Signed out of that device'),
  });
  const signOutOthers = useMutation({
    mutationFn: () => api.post<{ signedOut: number }>('/auth/sessions/revoke-others', {}, { noQueue: true }),
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
    onSuccess: r => toast(r.signedOut === 1 ? 'Signed out of 1 other device' : `Signed out of ${r.signedOut} other devices`),
  });

  const others = sessions.data?.filter(s => !s.current) ?? [];

  async function onSignOutOthers() {
    const ok = await confirm(
      'Sign out of all other devices?',
      'Every other phone or browser signed in to your account will be signed out straight away. This device stays signed in.',
      'Sign out others',
    );
    if (ok) signOutOthers.mutate();
  }

  return (
    <Screen
      nav="back"
      title="Devices"
      onRefresh={() => sessions.refetch()}
      refreshing={sessions.isRefetching}
      footer={
        others.length > 0 ? (
          <Button title="Sign out of all other devices" variant="danger" onPress={onSignOutOthers} loading={signOutOthers.isPending} />
        ) : undefined
      }
    >
      <T color="textMuted">
        Everywhere your account is signed in. If you do not recognise a device, sign it out; it stops working at once.
      </T>

      {sessions.isPending ? (
        <Loading shape="list" />
      ) : sessions.isError ? (
        <ErrorState error={sessions.error} onRetry={() => sessions.refetch()} />
      ) : (
        sessions.data.map(s => (
          <Card key={s.id}>
            <View style={styles.row}>
              <View style={[styles.icon, { backgroundColor: c.brandSoft }]}>
                <Ionicons
                  name={s.platform === 'web' ? 'globe-outline' : 'phone-portrait-outline'}
                  size={20}
                  color={c.brand}
                />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="h2">{deviceName(s)}</T>
                <T v="small" color={s.current ? 'brand' : 'textMuted'}>
                  {s.current ? 'This device' : `Last used ${ago(s.lastUsedAt)}`}
                </T>
                <T v="small" color="textMuted">
                  Signed in with {METHODS[s.method]} on{' '}
                  {new Date(s.signedInAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                </T>
              </View>
            </View>
            {!s.current && (
              <Button
                title="Sign out"
                variant="secondary"
                small
                onPress={() => signOutOne.mutate(s.id)}
                loading={signOutOne.isPending && signOutOne.variables === s.id}
                style={{ alignSelf: 'flex-start', marginTop: 12 }}
              />
            )}
          </Card>
        ))
      )}

      {sessions.data && others.length === 0 && (
        <T v="small" color="textMuted" center>
          You are not signed in anywhere else.
        </T>
      )}

      <InlineError error={signOutOne.error ?? signOutOthers.error} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
