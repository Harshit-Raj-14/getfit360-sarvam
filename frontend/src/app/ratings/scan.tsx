import { router } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '@/api/errors';
import { Button } from '@/components/Button';
import { CameraPanel } from '@/components/CameraPanel';
import { MissingProduct } from '@/components/MissingProduct';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Field, InlineError } from '@/components/ui';
import { useBarcodeLookup } from '@/hooks/queries';
import { useLookupLabel } from '@/hooks/useLookupLabel';

const CAMERA_HEIGHT = 300;
/** EAN-8 to ITF-14: what the server accepts as a product barcode. */
const BARCODE = /^\d{8,14}$/;

/** Scan a pack, or type the number under its barcode, to open the product's rating. */
export default function ScanForRating() {
  const lookup = useBarcodeLookup();
  const lookupLabel = useLookupLabel(lookup.isPending);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<unknown>(null);
  /** The barcode of a pack that was read but is not in the product database. */
  const [missing, setMissing] = useState<string | null>(null);
  const code = typed.replace(/\s/g, '');

  async function open(barcode: string) {
    setError(null);
    setMissing(null);
    try {
      const food = await lookup.mutateAsync(barcode);
      router.replace({ pathname: '/ratings/[id]', params: { id: food.id } });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setMissing(barcode);
      else setError(err);
    }
  }

  return (
    <Screen nav="back" title="Scan a pack">
      <CameraPanel
        photos={false}
        height={CAMERA_HEIGHT}
        mode="barcode"
        onModeChange={() => {}}
        onPhoto={() => {}}
        onBarcode={open}
        busy={lookup.isPending}
        busyLabel={lookupLabel}
      />
      <InlineError error={error} />
      {missing && <MissingProduct barcode={missing} onClose={() => setMissing(null)} />}
      <T v="small" color="textMuted" center>
        Point the camera at the barcode on the pack. Its score opens as soon as it is read.
      </T>

      <View style={{ gap: 10, marginTop: 8 }}>
        <Field
          label="Or type the number under the barcode"
          value={typed}
          onChangeText={setTyped}
          placeholder="e.g. 8901058000290"
          keyboardType="number-pad"
          returnKeyType="search"
          onSubmitEditing={() => BARCODE.test(code) && open(code)}
        />
        <Button
          title="See its rating"
          variant="secondary"
          onPress={() => open(code)}
          disabled={!BARCODE.test(code)}
          loading={lookup.isPending}
        />
      </View>
    </Screen>
  );
}
