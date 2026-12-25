import { router, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import React, { useRef, useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { ApiError } from '@/api/errors';
import { Button } from '@/components/Button';
import { PostMessage } from '@/components/PostMessage';
import { RUN_LOOKS, RUN_MAP_LOOK, RUN_SHAPE_RATIO, RUN_SHAPES, RunCard, type RunLook, type RunShape } from '@/components/RunCard';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Empty, Field, InlineError, Loading, Segmented } from '@/components/ui';
import { useCreatePost, useMapStatus, useRun } from '@/hooks/queries';
import { confirm } from '@/lib/confirm';
import { longDate } from '@/lib/dates';
import { goBack } from '@/lib/nav';
import { formatDuration, formatKm, kindName, KINDS, kindOf, paceOf, paceText, type Run } from '@/lib/run';
import type { MapStyle } from '@/lib/runMap';
import { deleteRun, renameRun, useRuns } from '@/lib/runs';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';

const PICTURE_WIDTH = 1080;

const MAP_STYLES: { value: MapStyle; label: string }[] = [
  { value: 'outdoors', label: 'Street map' },
  { value: 'satellite', label: 'Satellite (real ground)' },
];

/** The run as plain text, for places that cannot take a picture. */
function runAsText(run: Run): string {
  const pace = paceOf(kindOf(run), run.distanceM, run.durationS);
  return [
    `${run.title} · ${longDate(run.logDate)}`,
    `Distance: ${formatKm(run.distanceM)} km`,
    ...(pace.value ? [`${pace.label}: ${pace.value} ${pace.unit}`] : []),
    `Time: ${formatDuration(run.durationS)}`,
    '',
    'Tracked with GetFit 360',
  ].join('\n');
}

/** A finished run: its route as a picture that can be shared. */
export default function RunSummary() {
  const params = useLocalSearchParams<{ id: string; fresh?: string }>();
  const { runs, loaded } = useRuns();
  const mapOffered = useMapStatus().data?.available === true;
  const kept = runs.find(r => r.id === params.id);
  // Only the recent runs are kept on the phone. An older one, opened from a past day's
  // activity or report, is fetched from the account instead of being called deleted.
  const fetched = useRun(params.id, loaded && !kept);
  const run: (typeof runs)[number] | undefined = kept ?? fetched.data;
  const card = useRef<View>(null);
  // The line is drawn in front of the user once, straight after the run.
  const animate = params.fresh === '1';
  const [drawn, setDrawn] = useState(!animate);
  const [look, setLook] = useState<RunLook>('light');
  /** Square corners while the picture for the community feed is taken: posts there run from edge to edge. */
  const [square, setSquare] = useState(false);
  const [shape, setShape] = useState<RunShape>('post');
  const [mapStyle, setMapStyle] = useState<MapStyle>('outdoors');
  /** For the map look: null while the map is on its way. */
  const [mapLoaded, setMapLoaded] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const post = useCreatePost();
  /** Null until the user chooses to post to the community; then the words to go with the card. */
  const [message, setMessage] = useState<string | null>(null);

  if (!run) {
    return (
      <Screen nav="back" title="Your activity">
        {loaded && !fetched.isFetching ? <Empty icon="map-outline" title="This run, walk or ride could not be found" hint="It may have been deleted, or you are offline." /> : <Loading shape="detail" />}
      </Screen>
    );
  }
  const r = run;
  const kind = kindOf(r);
  /** "run", "walk" or "ride", for the sentences. */
  const noun = KINDS[kind].noun;

  /** A new look or shape means a new map image, so sharing waits for it again. */
  function change(apply: () => void) {
    setMapLoaded(null);
    apply();
  }

  async function shareText() {
    const message = runAsText(r);
    try {
      await Share.share({ message });
    } catch {
      // Browsers without a share sheet: put it on the clipboard instead.
      await navigator.clipboard?.writeText(message);
      toast('Copied. Paste it anywhere to share');
    }
  }

  async function share() {
    setError(null);
    setBusy(true);
    try {
      // Browsers cannot turn the card into a picture, so they share the same run as text.
      if (Platform.OS === 'web' || !(await Sharing.isAvailableAsync())) return await shareText();
      // The size Instagram shows pictures at, whatever the size of this phone's screen.
      const uri = await captureRef(card, {
        format: 'png',
        quality: 1,
        result: 'tmpfile',
        width: PICTURE_WIDTH,
        height: Math.round(PICTURE_WIDTH / RUN_SHAPE_RATIO[shape]),
      });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: `Share your ${kind}` });
    } catch (err) {
      setError(err instanceof Error ? "The picture couldn't be made. Try sharing as text instead." : err);
    } finally {
      setBusy(false);
    }
  }

  /** Posts the card as it looks now to the community feed, with the user's words. */
  async function postToCommunity() {
    setError(null);
    setSquare(true);
    try {
      // Two frames, so the square corners are drawn before the picture is taken.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const imageBase64 = await captureRef(card, {
        format: 'jpg',
        quality: 0.85,
        result: 'base64',
        width: PICTURE_WIDTH,
        height: Math.round(PICTURE_WIDTH / RUN_SHAPE_RATIO[shape]),
      });
      await post.mutateAsync({ kind: 'run', message: message?.trim() || undefined, imageBase64, runId: r.id });
      toast('Shared to the community');
      router.replace('/community');
    } catch (err) {
      setError(err instanceof ApiError ? err : `The ${kind} couldn't be posted. Please try again.`);
    } finally {
      setSquare(false);
    }
  }

  const ready = drawn && !(look === 'map' && mapLoaded === null);
  // Browsers cannot turn the card into a picture, and a run still waiting to be sent is not in the account yet.
  const canPost = Platform.OS !== 'web' && !r.unsent;

  async function remove() {
    if (!(await confirm(`Delete this ${kind}?`, 'Its route and the calories it added to your activity are removed.', 'Delete'))) return;
    goBack();
    deleteRun(r.id);
  }

  return (
    <Screen
      nav="back"
      title={animate ? `${kindName(kind)} complete` : `Your ${noun}`}
      footer={
        <>
          <InlineError error={error} />
          {message !== null ? (
            <Button title="Post to community" icon="people-outline" onPress={postToCommunity} loading={post.isPending} disabled={!ready} />
          ) : (
            canPost && <Button title="Post to community" icon="people-outline" variant="secondary" onPress={() => setMessage('')} disabled={!ready} />
          )}
          <Button title="Share" icon="share-outline" variant={message !== null ? 'secondary' : 'primary'} onPress={share} loading={busy} disabled={!ready} />
          {Platform.OS !== 'web' && <Button title="Share as text instead" variant="ghost" small onPress={shareText} />}
        </>
      }
    >
      <RunCard ref={card} run={r} look={look} shape={shape} animate={animate} onDrawn={() => setDrawn(true)} onMap={setMapLoaded} mapStyle={mapStyle} square={square} />

      <Segmented options={mapOffered ? [...RUN_LOOKS, RUN_MAP_LOOK] : RUN_LOOKS} value={look} onChange={v => change(() => setLook(v))} />
      {look === 'map' && <Segmented options={MAP_STYLES} value={mapStyle} onChange={v => change(() => setMapStyle(v))} />}
      {look === 'map' && mapLoaded === false && (
        <InlineError error="The map could not be loaded. Check your connection, or share the route without it." />
      )}
      <Segmented options={RUN_SHAPES} value={shape} onChange={v => change(() => setShape(v))} />

      {message !== null && (
        <Card>
          <PostMessage value={message} onChange={setMessage} />
        </Card>
      )}

      <T v="small" color="textMuted" center>
        {Platform.OS === 'web'
          ? `In the browser your ${noun} is shared as text. The phone app sends this card as a picture.`
          : shape === 'story'
            ? 'Sized for an Instagram or WhatsApp story. It is sent as a picture, anywhere you choose.'
            : 'This card is sent as a picture, to Instagram, WhatsApp or anywhere else you choose.'}
      </T>

      <T v="caption" color="textFaint" center>
        On the route: the green dot is where you started and the flag is where you finished. The numbered dots mark each kilometre you passed (1 = 1 km, 2 = 2 km).
      </T>

      <Card style={styles.details}>
        <Detail label="Distance" value={`${formatKm(r.distanceM)} km`} />
        <Detail label="Time moving" value={formatDuration(r.durationS)} />
        <Detail label={paceOf(kind, r.distanceM, r.durationS).label} value={paceText(kind, r.distanceM, r.durationS) ?? '–'} />
        {/* Steps mean nothing on a bike, so a ride does not list them. */}
        {KINDS[kind].steps && <Detail label="Steps" value={r.steps != null ? fmt(r.steps) : 'Not counted'} />}
        <Detail label="Elevation gain" value={r.elevationGainM != null ? `${fmt(r.elevationGainM)} m` : 'Not measured'} />
        {KINDS[kind].peaks && <Detail label="Max speed" value={r.maxSpeedKmh != null ? `${r.maxSpeedKmh.toFixed(1)} km/h` : 'Not measured'} />}
        {KINDS[kind].peaks && <Detail label="Highest point" value={r.maxElevationM != null ? `${fmt(r.maxElevationM)} m above sea level` : 'Not measured'} />}
      </Card>

      {kept && <Field label={`Name this ${noun}`} value={r.title} onChangeText={title => renameRun(r.id, title)} maxLength={60} placeholder={`Morning ${noun}`} />}

      <Card>
        <T v="strong" num>
          {fmt(r.caloriesKcal)} kcal burned
        </T>
        <T v="small" color="textMuted">
          An estimate from the distance and your weight. {r.unsent ? 'It is added to your activity once the run reaches your account.' : `It was added to your activity for ${longDate(r.logDate)}.`}
        </T>
      </Card>

      <Button title={`Delete this ${kind}`} variant="ghost" small onPress={remove} />
    </Screen>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detail}>
      <T color="textMuted" style={{ flex: 1 }}>
        {label}
      </T>
      <T v="strong" num>
        {value}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  details: { gap: 10 },
  detail: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
