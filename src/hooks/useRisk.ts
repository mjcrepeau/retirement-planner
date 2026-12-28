import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { simulateInWorkers } from '../workers/riskPool';
import { simulateAges, simulateLowerReturns, simulatePlan, type RiskPlan, type RiskResult } from '../utils/riskModel';

export type RiskState =
  | { status: 'none' | 'running' | 'failed' }
  | { status: 'ready'; result: RiskResult };

/**
 * How far the simulations have got, 0 to 1. Kept outside React state so that
 * only the progress bar re-renders as it moves, not App and its charts.
 */
export interface RiskProgress {
  get: () => number;
  set: (value: number) => void;
  subscribe: (listener: () => void) => () => void;
}

function createProgress(): RiskProgress {
  let value = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: next => {
      value = next;
      listeners.forEach(listener => listener());
    },
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useRiskProgress(progress: RiskProgress): number {
  return useSyncExternalStore(progress.subscribe, progress.get);
}

/**
 * Runs the risk simulations in the background, restarting whenever the plan
 * changes. Only the latest plan's results are returned. A null plan has
 * nothing to simulate. `everyAge` adds the other retirement ages, which take
 * many times as long; the plan's own chance is shown while they run.
 */
export function useRisk(plan: RiskPlan | null, everyAge: boolean): { risk: RiskState; progress: RiskProgress } {
  const [progress] = useState(createProgress);
  const [latest, setLatest] = useState<{ plan: RiskPlan; result: RiskResult | null } | null>(null);

  useEffect(() => {
    if (!plan) return;
    const controller = new AbortController();
    const { signal } = controller;
    const simulate = (tested: RiskPlan) => simulateInWorkers(tested, signal);
    const run = async () => {
      progress.set(0);
      const planned = await simulatePlan(plan, simulate);
      setLatest({ plan, result: planned });
      if (!everyAge) return;
      const [lowerReturnsChance, ages] = await Promise.all([
        simulateLowerReturns(plan, simulate),
        planned.ages ?? simulateAges(plan, planned.chance, simulate, progress.set),
      ]);
      setLatest({ plan, result: { ...planned, ages, lowerReturnsChance } });
    };
    run().catch(error => {
      if (signal.aborted) return;
      console.warn('The risk simulations failed:', error);
      setLatest({ plan, result: null });
    });
    return () => controller.abort();
  }, [plan, everyAge, progress]);

  const risk = useMemo<RiskState>(() => {
    if (!plan) return { status: 'none' };
    if (latest?.plan !== plan) return { status: 'running' };
    return latest.result ? { status: 'ready', result: latest.result } : { status: 'failed' };
  }, [plan, latest]);
  return { risk, progress };
}
