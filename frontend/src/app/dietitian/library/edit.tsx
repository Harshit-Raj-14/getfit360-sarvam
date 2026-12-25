import { router, useLocalSearchParams } from 'expo-router';
import React from 'react';
import type { LibraryPlan } from '@/api/dietitianTypes';
import type { MealPlanInput } from '@/api/types';
import { PlanEditor } from '@/components/PlanEditor';
import { Screen } from '@/components/Screen';
import { ErrorState, Loading } from '@/components/ui';
import { useLibraryActions, useLibraryPlan } from '@/hooks/dietitian';
import { goBack } from '@/lib/nav';
import { toast } from '@/lib/toast';

/** A dietitian builds a plan for her library, or changes one that is there. The same editor as everywhere. */
export default function LibraryPlanEditor() {
  const { planId } = useLocalSearchParams<{ planId?: string }>();
  const plan = useLibraryPlan(planId ?? null);

  // A plan being edited is shown once it has arrived: the editor starts from what it is given.
  if (planId && !plan.data) {
    return (
      <Screen nav="back" title="Edit plan">
        {plan.isError ? <ErrorState error={plan.error} onRetry={() => plan.refetch()} /> : <Loading shape="form" />}
      </Screen>
    );
  }
  return <Editor plan={planId ? plan.data : undefined} />;
}

function Editor({ plan }: { plan?: LibraryPlan }) {
  const { create, update } = useLibraryActions();

  async function save(input: MealPlanInput) {
    if (plan) {
      await update.mutateAsync({ planId: plan.id, input });
      toast('Plan saved');
      goBack();
    } else {
      const saved = await create.mutateAsync(input);
      toast('Plan added to your library');
      // Straight on to the plan, where it can be sent.
      router.replace({ pathname: '/dietitian/library/[id]', params: { id: saved.id } });
    }
  }

  return (
    <PlanEditor
      plan={plan}
      owner={{
        name: 'your clients',
        // The advice about calories is about one person; a library plan is for many.
        sex: null,
        goal: null,
        save,
        saving: create.isPending || update.isPending,
        error: create.error ?? update.error,
        title: plan ? 'Edit library plan' : 'New library plan',
        saveLabel: plan ? 'Save changes' : 'Save to my library',
      }}
    />
  );
}
