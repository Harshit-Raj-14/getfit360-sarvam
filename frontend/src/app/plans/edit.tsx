import { useLocalSearchParams } from 'expo-router';
import React from 'react';
import { PlanEditor } from '@/components/PlanEditor';
import { Screen } from '@/components/Screen';
import { ErrorState, Loading } from '@/components/ui';
import { usePlan } from '@/hooks/queries';

export default function EditPlan() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const plan = usePlan(id);

  if (plan.isPending || plan.isError) {
    return (
      <Screen nav="back" title="Edit plan">
        {plan.isPending ? <Loading shape="form" /> : <ErrorState error={plan.error} onRetry={() => plan.refetch()} />}
      </Screen>
    );
  }
  return <PlanEditor plan={plan.data} />;
}
