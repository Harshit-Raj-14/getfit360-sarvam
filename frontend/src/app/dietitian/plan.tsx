import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import type { ClientPlan, LibraryPlan } from '@/api/dietitianTypes';
import type { MealPlanInput } from '@/api/types';
import { PlanEditor } from '@/components/PlanEditor';
import { Screen } from '@/components/Screen';
import { ErrorState, Loading, ToggleRow } from '@/components/ui';
import { useClient, useClientPlan, useClientPlanActions, useLibraryPlan } from '@/hooks/dietitian';
import { goBack } from '@/lib/nav';
import { toast } from '@/lib/toast';

/**
 * A dietitian builds a plan for a client, changes one the client has, or starts from a plan
 * of her library (`fromPlanId`) and adjusts it for this one person before sending it. It is
 * the same editor the client uses for their own plans; only where the plan is saved differs.
 */
export default function ClientPlanEditor() {
  const { clientId, planId, fromPlanId, name } = useLocalSearchParams<{ clientId: string; planId?: string; fromPlanId?: string; name?: string }>();
  const plan = useClientPlan(clientId, planId ?? null);
  const source = useLibraryPlan(fromPlanId ?? null);
  // The plan being edited, or the one being copied, is shown once it has arrived: the editor starts from what it is given.
  const waitingFor = planId ? plan : fromPlanId ? source : null;

  if (waitingFor && (waitingFor.isPending || waitingFor.isError)) {
    return (
      <Screen nav="back" title={planId ? 'Edit plan' : 'New plan'}>
        {waitingFor.isPending ? <Loading shape="form" /> : <ErrorState error={waitingFor.error} onRetry={() => waitingFor.refetch()} />}
      </Screen>
    );
  }
  return <Editor clientId={clientId} name={name || 'your client'} plan={planId ? plan.data : undefined} source={fromPlanId ? source.data : undefined} />;
}

function Editor({ clientId, name, plan, source }: { clientId: string; name: string; plan?: ClientPlan; source?: LibraryPlan }) {
  // The client's goal and sex are for the calorie advice only, so the page does not wait for them.
  const overview = useClient(clientId).data;
  const { create, update } = useClientPlanActions(clientId);
  const [activate, setActivate] = useState(true);
  const [keep, setKeep] = useState(false);

  async function save(input: MealPlanInput) {
    if (plan) {
      await update.mutateAsync({ planId: plan.id, input });
      toast('Plan saved');
    } else {
      await create.mutateAsync({ ...input, activate, sourcePlanId: source?.id, saveToLibrary: !source && keep });
      toast(activate ? `${name} is now following this plan` : `Plan sent to ${name}`);
    }
    goBack();
  }

  return (
    <PlanEditor
      plan={plan}
      startFrom={source}
      owner={{
        name,
        sex: overview?.profile.sex ?? null,
        goal: overview?.goal ?? null,
        save,
        saving: create.isPending || update.isPending,
        error: create.error ?? update.error,
        title: source ? `${source.name} for ${name}` : undefined,
        saveLabel: plan ? undefined : `Send to ${name}`,
        extra: plan ? undefined : (
          <>
            <ToggleRow
              title="Start using it today"
              hint={`Its meals appear on ${name}'s home page and when they log a meal.`}
              value={activate}
              onChange={setActivate}
              last={!!source}
            />
            {/* A plan that came from the library is there already; the changes made here are for this one person. */}
            {!source && <ToggleRow title="Keep a copy in my plan library" hint="To send to other clients later." value={keep} onChange={setKeep} last />}
          </>
        ),
      }}
    />
  );
}
