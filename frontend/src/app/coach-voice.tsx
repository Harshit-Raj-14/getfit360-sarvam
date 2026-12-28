import React, { useCallback } from 'react';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, InlineError } from '@/components/ui';
import { VOICE_CLIP, useSpeech } from '@/hooks/useSpeech';
import { removeCoachVoice, saveCoachVoice, useHasCoachVoice, type VoiceClip } from '@/lib/coachVoice';
import { toast } from '@/lib/toast';

const keep = async (clip: VoiceClip) => {
  await saveCoachVoice(clip);
  return { text: 'saved', language: null };
};

/** Records the voice the coach answers in: the user's own, or that of someone at home who agrees. */
export default function CoachVoice() {
  const recorded = useHasCoachVoice();
  const saved = useCallback(() => toast('Saved. Your coach will use this voice from the next meal.'), []);
  const voice = useSpeech(saved, { write: keep, hint: 'That was too short. Please speak for about 10 seconds.', clip: VOICE_CLIP });

  return (
    <Screen nav="back" title="Coach's voice">
      <T color="textMuted">Record about 10 seconds, and your coach will answer in that voice, in any language.</T>
      <Card style={{ gap: 14 }}>
        <T v="label" color="textMuted">
          Read this aloud, or say anything you like
        </T>
        <T v="h2">Hello! I hope you had a good day. Drink some water, eat your food slowly, and tell me what you had for lunch today. I am always here to help you.</T>
        {voice.supported ? (
          <Button
            title={voice.listening ? 'Stop and save' : recorded ? 'Record again' : 'Start recording'}
            icon={voice.listening ? 'stop' : 'mic'}
            loading={voice.working}
            onPress={voice.listening ? voice.stop : voice.start}
          />
        ) : (
          <T color="textMuted">Recording does not work in this browser.</T>
        )}
        <InlineError error={voice.error} />
      </Card>
      {recorded && !voice.listening && <Button title="Use the usual voice" variant="secondary" onPress={() => void removeCoachVoice()} />}
      <T v="caption" color="textMuted">
        Record only your own voice, or someone who has agreed. The recording stays on this device. It is sent to Sarvam only while the coach answers, and is not kept there by us.
      </T>
    </Screen>
  );
}
