import type { Account, Assumptions, IncomeStream, Profile, ReturnScenario } from '../types';
import { getTaxTreatment } from '../types';
import type { CountryCode, CountryConfig } from '../countries';
import { calculateAccumulation, effectiveRetirementAge } from './projections';
import { calculateWithdrawals } from './withdrawals';
import { planFigures } from './planCompare';
import { resolvePlanInputs } from './planInputs';
import { activeSpendingSteps, spendsAmount } from './spending';

/** The plan as entered: what the forms edit, before resolvePlanInputs. */
export interface PlanInputs {
  accounts: Account[];
  profile: Profile;
  assumptions: Assumptions;
  incomeStreams: IncomeStream[];
  country: CountryCode;
  countryConfig: CountryConfig;
  scenario: ReturnScenario;
}

/**
 * One answer. `value` is null when no value of that input works. Every value
 * has been simulated: entering it in the form gives a plan that lasts.
 */
export interface PlanFix {
  value: number | null;
}

export interface SavingsFix extends PlanFix {
  /** Return the extra savings earn, in the return scenario shown. */
  returnRate: number;
}

export interface RateFix extends PlanFix {
  /**
   * What the first year of retirement leaves to spend after tax, in today's
   * dollars, at `value` and at the planned rate (the Summary's own figure).
   * Null where there is no rate or nothing to measure.
   */
  spending: number | null;
  plannedSpending: number | null;
}

/**
 * What would make a plan last to life expectancy or, for one that already
 * does, how far each input could move before it no longer would. Each answer
 * changes one input and leaves the rest. An answer that doesn't apply to the
 * plan is undefined.
 */
export interface PlanFixes {
  /** The plan covers its spending every year to life expectancy. */
  lasts: boolean;
  /**
   * The retirement age closest to the planned one that works (plan short),
   * or the earliest with every age up to the planned one working (plan
   * lasts). Not given for a plan already retired, nor for one that lasts in
   * the "% of portfolio" mode, where a small portfolio just spends less, nor
   * for a short one with no later age to try.
   */
  retirementAge?: PlanFix;
  /**
   * Extra savings per month in today's dollars, rising with inflation, into
   * a taxable account until retirement. Only for a plan that is short, in
   * the amount mode: a percentage would spend the extra savings too.
   */
  extraMonthlySavings?: SavingsFix;
  /**
   * The most the plan can spend a year in today's dollars, after tax (amount
   * mode). Later spending changes scale by the same factor.
   */
  annualSpending?: PlanFix;
  /** The highest withdrawal rate that lasts ("% of portfolio" mode). */
  withdrawalRate?: RateFix;
}

/** Answers are whole multiples of these, so each can be typed in as shown. */
export const SPENDING_STEP = 100;
const SAVINGS_STEP = 10;
/** Withdrawal rates are searched in tenths of a percent, the form's precision. */
const RATE_STEPS_PER_UNIT = 1000;
/** The form's lowest and highest withdrawal rates, 1% and 10%. */
const MIN_RATE_STEPS = 10;
const MAX_RATE_STEPS = 100;
export const MAX_WITHDRAWAL_RATE = MAX_RATE_STEPS / RATE_STEPS_PER_UNIT;
/** The form's highest retirement age. */
const MAX_RETIREMENT_AGE = 100;
/** Past these the search reports no answer. */
const MAX_MONTHLY_SAVINGS = 10_000_000;
const MAX_SPENDING = 1e10;

/** Id of the account the extra savings go into; never part of a plan. */
const EXTRA_SAVINGS_ID = '~extra-savings';

/** True when the plan, run as the page runs it, has no year short of its spending. */
export function planLasts(plan: PlanInputs): boolean {
  const { profile, countryConfig, incomeStreams } = plan;
  const shown = resolvePlanInputs(plan.accounts, profile, plan.assumptions, countryConfig, plan.scenario);
  const accumulation = calculateAccumulation(shown.accounts, profile, countryConfig);
  return (
    calculateWithdrawals(shown.accounts, profile, shown.assumptions, accumulation, countryConfig, incomeStreams)
      .portfolioDepletionAge === null
  );
}

/** The first year's spending after tax in today's dollars, as the Summary shows it. */
function firstYearSpending(plan: PlanInputs): number | null {
  const { profile, countryConfig, incomeStreams } = plan;
  const shown = resolvePlanInputs(plan.accounts, profile, plan.assumptions, countryConfig, plan.scenario);
  const accumulation = calculateAccumulation(shown.accounts, profile, countryConfig);
  const retirement = calculateWithdrawals(
    shown.accounts, profile, shown.assumptions, accumulation, countryConfig, incomeStreams
  );
  return planFigures(profile, shown.assumptions, accumulation, retirement)?.afterTaxSpending ?? null;
}

export function withRetirementAge(plan: PlanInputs, retirementAge: number): PlanInputs {
  return { ...plan, profile: { ...plan.profile, retirementAge } };
}

/** The spending changes in effect, each scaled by `factor` to whole dollars. */
export function scaledSpendingSteps(plan: PlanInputs, factor: number) {
  return activeSpendingSteps(plan.assumptions, plan.profile.retirementAge).map(step => ({
    ...step,
    annualSpending: Math.floor(step.annualSpending * factor),
  }));
}

/** The plan spending `annualSpending`, with later changes scaled to match. */
export function withAnnualSpending(plan: PlanInputs, annualSpending: number): PlanInputs {
  const base = plan.assumptions.annualSpending ?? 0;
  return {
    ...plan,
    assumptions: {
      ...plan.assumptions,
      annualSpending,
      spendingSteps: base > 0 ? scaledSpendingSteps(plan, annualSpending / base) : [],
    },
  };
}

export function withWithdrawalRate(plan: PlanInputs, safeWithdrawalRate: number): PlanInputs {
  return { ...plan, assumptions: { ...plan.assumptions, safeWithdrawalRate } };
}

/**
 * The return for the extra savings: the plan's first taxable account's, or
 * else the average of its accounts weighted by today's balances.
 */
function extraSavingsReturn(accounts: Account[]): number {
  const taxable = accounts.find(account => getTaxTreatment(account.type) === 'taxable');
  if (taxable) return taxable.returnRate;
  const total = accounts.reduce((sum, account) => sum + account.balance, 0);
  return total > 0
    ? accounts.reduce((sum, account) => sum + account.returnRate * account.balance, 0) / total
    : accounts.reduce((sum, account) => sum + account.returnRate, 0) / accounts.length;
}

/**
 * The plan saving `monthly` more. It goes into a taxable account of its own,
 * which has no contribution limit to run into and earns no employer match.
 */
export function withExtraSavings(plan: PlanInputs, monthly: number): PlanInputs {
  const account: Account = {
    id: EXTRA_SAVINGS_ID,
    name: 'Extra savings',
    type: plan.country === 'CA' ? 'non_registered' : 'taxable',
    balance: 0,
    annualContribution: monthly * 12,
    contributionGrowthRate: plan.assumptions.inflationRate,
    returnRate: extraSavingsReturn(plan.accounts),
  };
  return { ...plan, accounts: [...plan.accounts, account] };
}

/** The largest whole number in [low, high) that works, given that `low` does and `high` doesn't. */
function largestWorking(low: number, high: number, works: (n: number) => boolean): number {
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (works(mid)) low = mid;
    else high = mid;
  }
  return low;
}

/** The latest retirement age that leaves a year of retirement. */
export const latestRetirementAge = (lifeExpectancy: number) => Math.min(MAX_RETIREMENT_AGE, lifeExpectancy - 1);

function findRetirementAge(plan: PlanInputs, lasts: boolean): PlanFix {
  const { currentAge, retirementAge, lifeExpectancy } = plan.profile;
  const works = (age: number) => planLasts(withRetirementAge(plan, age));
  // Ages are few, so they are tried one by one. That stays right where a
  // later age is no better (a spending change it moves past stops applying).
  if (lasts) {
    let earliest = retirementAge;
    while (earliest > currentAge && works(earliest - 1)) earliest--;
    return { value: earliest };
  }
  const latest = latestRetirementAge(lifeExpectancy);
  for (let age = retirementAge + 1; age <= latest; age++) {
    if (works(age)) return { value: age };
  }
  return { value: null };
}

function findExtraSavings(plan: PlanInputs): SavingsFix {
  const { accounts } = withExtraSavings(plan, SAVINGS_STEP);
  const returnRate = resolvePlanInputs(
    accounts, plan.profile, plan.assumptions, plan.countryConfig, plan.scenario
  ).accounts.find(account => account.id === EXTRA_SAVINGS_ID)!.returnRate;
  const falls = (steps: number) => !planLasts(withExtraSavings(plan, steps * SAVINGS_STEP));
  let low = 0; // The plan as it is falls short.
  let high = 1;
  while (falls(high)) {
    low = high;
    high *= 2;
    if (high * SAVINGS_STEP > MAX_MONTHLY_SAVINGS) return { value: null, returnRate };
  }
  return { value: (largestWorking(low, high, falls) + 1) * SAVINGS_STEP, returnRate };
}

function findAnnualSpending(plan: PlanInputs, lasts: boolean): PlanFix | undefined {
  const planned = plan.assumptions.annualSpending ?? 0;
  // Spending that is $0 until a later change has nothing to scale.
  if (planned <= 0 && activeSpendingSteps(plan.assumptions, plan.profile.retirementAge).length > 0) {
    return undefined;
  }
  const works = (steps: number) => planLasts(withAnnualSpending(plan, steps * SPENDING_STEP));
  if (!lasts) {
    // Spending nothing always works; the planned amount doesn't.
    const high = Math.ceil(planned / SPENDING_STEP);
    return { value: largestWorking(0, high, works) * SPENDING_STEP };
  }
  let low = Math.floor(planned / SPENDING_STEP);
  let high = Math.max(1, low * 2);
  while (works(high)) {
    low = high;
    high *= 2;
    if (high * SPENDING_STEP > MAX_SPENDING) return { value: null };
  }
  // The planned amount itself works, even where the step below it is lower.
  return { value: Math.max(planned, largestWorking(low, high, works) * SPENDING_STEP) };
}

function findWithdrawalRate(plan: PlanInputs, lasts: boolean): PlanFix {
  const planned = plan.assumptions.safeWithdrawalRate;
  const works = (steps: number) => planLasts(withWithdrawalRate(plan, steps / RATE_STEPS_PER_UNIT));
  // Rounded first, so 0.041 × 1000 = 41.00000000000001 stays 41.
  const plannedSteps = Number((planned * RATE_STEPS_PER_UNIT).toFixed(6));
  if (!lasts) {
    if (plannedSteps <= MIN_RATE_STEPS || !works(MIN_RATE_STEPS)) return { value: null };
    return { value: largestWorking(MIN_RATE_STEPS, Math.ceil(plannedSteps), works) / RATE_STEPS_PER_UNIT };
  }
  if (plannedSteps >= MAX_RATE_STEPS || works(MAX_RATE_STEPS)) {
    return { value: Math.max(planned, MAX_RATE_STEPS / RATE_STEPS_PER_UNIT) };
  }
  const rate = largestWorking(Math.floor(plannedSteps), MAX_RATE_STEPS, works) / RATE_STEPS_PER_UNIT;
  return { value: Math.max(planned, rate) };
}

/**
 * Solve for each input in turn by rerunning the whole plan (growth, taxes,
 * minimum withdrawals, default withdrawal ages) with that input changed.
 * Null without accounts or without years of retirement.
 */
export function calculatePlanFixes(plan: PlanInputs): PlanFixes | null {
  const { profile, assumptions } = plan;
  if (plan.accounts.length === 0 || profile.lifeExpectancy <= effectiveRetirementAge(profile)) return null;

  const lasts = planLasts(plan);
  const amountMode = spendsAmount(assumptions);
  const working = profile.retirementAge > profile.currentAge;
  const fixes: PlanFixes = { lasts };

  const canMoveAge = lasts ? amountMode : profile.retirementAge < latestRetirementAge(profile.lifeExpectancy);
  if (working && canMoveAge) fixes.retirementAge = findRetirementAge(plan, lasts);
  if (amountMode) {
    if (working && !lasts) fixes.extraMonthlySavings = findExtraSavings(plan);
    fixes.annualSpending = findAnnualSpending(plan, lasts);
  } else {
    const { value } = findWithdrawalRate(plan, lasts);
    fixes.withdrawalRate = {
      value,
      spending: value === null ? null : firstYearSpending(withWithdrawalRate(plan, value)),
      plannedSpending: firstYearSpending(plan),
    };
  }
  return fixes;
}
