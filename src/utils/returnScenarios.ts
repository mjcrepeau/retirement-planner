import type { Account, Assumptions, ReturnScenario } from '../types';

/** Points every return moves in the conservative and optimistic scenarios. */
export const DEFAULT_RETURN_SPREAD = 0.02;

/** Returns never fall below −100%, however far a scenario shifts them. */
const MIN_RETURN = -0.99;

export const RETURN_SCENARIO_LABELS: Record<ReturnScenario, string> = {
  conservative: 'Conservative',
  expected: 'Expected',
  optimistic: 'Optimistic',
};

/** The change a scenario makes to every return, as a decimal. */
export function returnAdjustment(assumptions: Assumptions, scenario: ReturnScenario): number {
  if (scenario === 'conservative') {
    return -Math.abs(assumptions.conservativeReturnSpread ?? DEFAULT_RETURN_SPREAD);
  }
  if (scenario === 'optimistic') {
    return Math.abs(assumptions.optimisticReturnSpread ?? DEFAULT_RETURN_SPREAD);
  }
  return 0;
}

/** "2 points lower", "1.5 points higher" or "as entered". */
export function describeAdjustment(adjustment: number): string {
  if (adjustment === 0) return 'Returns as entered';
  const points = Math.abs(adjustment * 100).toLocaleString('en-US', { maximumFractionDigits: 1 });
  return `Every return ${points} ${points === '1' ? 'point' : 'points'} ${adjustment < 0 ? 'lower' : 'higher'}`;
}

/**
 * The accounts and assumptions a return scenario computes from: every
 * account's return and the retirement return shifted by the scenario's
 * adjustment. The inputs themselves are left alone (the scenario is a view,
 * not part of the plan); the adjusted assumptions carry
 * `appliedReturnScenario` so exports can say what they show.
 */
export function applyReturnScenario(
  accounts: Account[],
  assumptions: Assumptions,
  scenario: ReturnScenario
): { accounts: Account[]; assumptions: Assumptions } {
  const adjustment = returnAdjustment(assumptions, scenario);
  if (adjustment === 0) return { accounts, assumptions };
  const shift = (rate: number) => Math.max(MIN_RETURN, rate + adjustment);
  return {
    accounts: accounts.map(account => ({ ...account, returnRate: shift(account.returnRate) })),
    assumptions: {
      ...assumptions,
      retirementReturnRate: shift(assumptions.retirementReturnRate),
      appliedReturnScenario: { scenario, adjustment },
    },
  };
}
