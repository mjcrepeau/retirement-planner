import type { Assumptions, SpendingStep } from '../types';

/** True when spending is an after-tax amount rather than a withdrawal rate. */
export function spendsAmount(assumptions: Assumptions): boolean {
  return assumptions.spendingMode === 'amount';
}

/**
 * Steps in age order, dropping malformed ones. Of two steps at the same age
 * only the one listed last is kept (the form flags duplicates, so this is
 * only a deterministic rule for plans that have them).
 */
export function sortedSpendingSteps(steps: SpendingStep[] = []): SpendingStep[] {
  const byAge = new Map<number, SpendingStep>();
  for (const step of steps) {
    if (Number.isFinite(step.fromAge) && step.annualSpending >= 0) byAge.set(step.fromAge, step);
  }
  return [...byAge.values()].sort((a, b) => a.fromAge - b.fromAge);
}

/**
 * Annual spending at an age in today's dollars, after tax: the base amount,
 * replaced by each step whose age has been reached (the latest one wins).
 * A step dated at or before the retirement age (which the form flags)
 * therefore replaces the base amount from the first year of retirement.
 */
export function spendingAtAge(assumptions: Assumptions, age: number): number {
  let spending = Math.max(0, assumptions.annualSpending ?? 0);
  for (const step of sortedSpendingSteps(assumptions.spendingSteps)) {
    if (age >= step.fromAge) spending = step.annualSpending;
  }
  return spending;
}

/** Steps sorted by age for the form: stable, so steps at the same age keep their order. */
export function orderSpendingSteps(steps: SpendingStep[]): SpendingStep[] {
  return [...steps].sort((a, b) => a.fromAge - b.fromAge);
}

/**
 * A field error for each step's age, or undefined: a change must start after
 * the retirement age (the base amount covers retirement until then), and two
 * changes can't start at the same age.
 */
export function spendingStepErrors(
  steps: SpendingStep[],
  retirementAge: number
): (string | undefined)[] {
  return steps.map((step, index) => {
    if (step.fromAge <= retirementAge) {
      return `Must be after you retire at ${retirementAge}. Until then it replaces the spending above from retirement.`;
    }
    if (steps.some((other, i) => i !== index && other.fromAge === step.fromAge)) {
      return `Another change starts at ${step.fromAge}. Give each a different age; only the last one listed is used.`;
    }
    return undefined;
  });
}

/**
 * The step "Add a spending change" adds: ten years after the latest change
 * (or retirement), at 80% of the spending before it, the usual shape of a
 * step down.
 */
export function nextSpendingStep(
  steps: SpendingStep[],
  baseSpending: number,
  retirementAge: number
): SpendingStep {
  const latest = steps.reduce<SpendingStep | undefined>(
    (max, step) => (max === undefined || step.fromAge >= max.fromAge ? step : max),
    undefined
  );
  const fromAge = Math.min(120, Math.max(latest?.fromAge ?? retirementAge, retirementAge) + 10);
  const before = latest?.annualSpending ?? baseSpending;
  return { fromAge, annualSpending: Math.round((before * 0.8) / 1000) * 1000 };
}
