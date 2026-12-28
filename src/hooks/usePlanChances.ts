import { useEffect, useMemo, useState } from 'react';
import { simulateInWorkers } from '../workers/riskPool';
import { simulatePlan, type RiskPlan } from '../utils/riskModel';

/** A chance from 0 to 1, or why there isn't one. */
export type PlanChance = number | 'none' | 'running' | 'failed';

/**
 * The chance each plan lasts, simulated in the background. Results are kept
 * by the plan's content, so changing one plan doesn't rerun the others.
 */
export function usePlanChances(plans: (RiskPlan | null)[]): PlanChance[] {
  const [known, setKnown] = useState<ReadonlyMap<string, number | 'failed'>>(new Map());
  const keys = useMemo(() => plans.map(plan => plan && JSON.stringify(plan)), [plans]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const wanted = new Set(keys);
    plans.forEach((plan, i) => {
      const key = keys[i];
      if (!plan || !key || known.has(key) || keys.indexOf(key) !== i) return;
      const finish = (chance: number | 'failed') =>
        // Only the plans on show are kept.
        setKnown(prev => new Map([...prev].filter(([k]) => wanted.has(k))).set(key, chance));
      simulatePlan(plan, tested => simulateInWorkers(tested, signal)).then(
        result => {
          if (!signal.aborted) finish(result.chance);
        },
        error => {
          if (signal.aborted) return;
          console.warn('The risk simulations failed:', error);
          finish('failed');
        }
      );
    });
    return () => controller.abort();
    // `known` is left out: each result would restart the runs still going.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);

  return keys.map(key => (key ? known.get(key) ?? 'running' : 'none'));
}
