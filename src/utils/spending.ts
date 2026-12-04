import type { Assumptions, SpendingStep } from '../types';

/** True when spending is an after-tax amount rather than a withdrawal rate. */
export function spendsAmount(assumptions: Assumptions): boolean {
  return assumptions.spendingMode === 'amount';
}

/** Steps in age order, dropping malformed ones. */
export function sortedSpendingSteps(steps: SpendingStep[] = []): SpendingStep[] {
  return steps
    .filter(step => Number.isFinite(step.fromAge) && step.annualSpending >= 0)
    .sort((a, b) => a.fromAge - b.fromAge);
}

/**
 * Annual spending at an age in today's dollars, after tax: the base amount,
 * replaced by each step whose age has been reached (the latest one wins).
 */
export function spendingAtAge(assumptions: Assumptions, age: number): number {
  let spending = Math.max(0, assumptions.annualSpending ?? 0);
  for (const step of sortedSpendingSteps(assumptions.spendingSteps)) {
    if (age >= step.fromAge) spending = step.annualSpending;
  }
  return spending;
}
