import type { Account, Assumptions, IncomeStream, MarketSwings, Profile, ReturnScenario } from '../types';
import { getCountryConfig, type CountryCode } from '../countries';
import { calculateAccumulation, effectiveRetirementAge } from './projections';
import { calculateWithdrawals } from './withdrawals';
import { resolvePlanInputs } from './planInputs';
import { latestRetirementAge, type PlanInputs } from './planFixes';
import { spendingAtAge, spendsAmount } from './spending';
import { presentValue } from './export/realDollars';

/** Market histories each retirement age is run through. */
export const SIMULATION_COUNT = 1000;

/**
 * Standard deviation of the logarithm of a year's growth. The returns
 * themselves spread a little wider: about 9, 13 and 20 points at a typical
 * return of 7%. The presets are round figures near the long US record for
 * bonds (8%), a 60/40 mix (12%) and stocks (17–20%).
 */
export const MARKET_SWINGS: Record<MarketSwings, { label: string; deviation: number; like: string }> = {
  low: { label: 'Low', deviation: 0.08, like: 'mostly bonds' },
  medium: { label: 'Medium', deviation: 0.12, like: 'a mix of stocks and bonds' },
  high: { label: 'High', deviation: 0.18, like: 'mostly stocks' },
};
export const DEFAULT_MARKET_SWINGS: MarketSwings = 'medium';

/** The range about two years in three (one standard deviation) fall in. */
export function usualReturns(typicalReturn: number, swings: MarketSwings): { low: number; high: number } {
  const spread = Math.exp(MARKET_SWINGS[swings].deviation);
  return { low: (1 + typicalReturn) / spread - 1, high: (1 + typicalReturn) * spread - 1 };
}

/** How much lower every return is in the check of what the chance hangs on. */
export const LOWER_RETURNS_BY = 0.01;

/** The most years either side of the planned age that are tested. */
const MAX_YEARS_AWAY = 15;
/** Years either side always shown, so a chance already at an extreme still has a curve. */
const MIN_YEARS_AWAY = 3;
/** Testing stops once the chance leaves this range. */
const LOW_ENOUGH = 0.5;
const HIGH_ENOUGH = 0.95;

/** Longer than any plan, so a history doesn't change when the plan's length does. */
const HISTORY_YEARS = 121;
const SEED = 20270101;

export interface AgeChance {
  age: number;
  /** Share of the market histories, 0 to 1. */
  chance: number;
}

export interface RiskResult {
  /** The chance spending is covered through life expectancy, retiring as planned. */
  chance: number;
  /** The chance it is still covered at each age of retirement, retiring as planned. */
  survival: AgeChance[];
  /**
   * The chance for each retirement age tested, in age order: null until they
   * have run, and empty for a plan already retired.
   */
  ages: AgeChance[] | null;
  /** The plan's chance with every return LOWER_RETURNS_BY less; null until it has run. */
  lowerReturnsChance: number | null;
}

/** What the simulations run on: plain data, so it can be posted to a worker. */
export interface RiskPlan {
  accounts: Account[];
  profile: Profile;
  assumptions: Assumptions;
  incomeStreams: IncomeStream[];
  country: CountryCode;
  scenario: ReturnScenario;
}

/**
 * What a "% of portfolio" plan spends in its first year of retirement, after
 * tax, in today's dollars, to the nearest $1,000. Always at the returns as
 * entered: were it to follow the return scenario, weaker markets would also
 * mean a smaller goal, and the chance would barely move.
 */
function plannedSpending(plan: PlanInputs): number {
  const { profile, countryConfig, incomeStreams } = plan;
  const { accounts, assumptions } = resolvePlanInputs(
    plan.accounts, profile, plan.assumptions, countryConfig, 'expected'
  );
  const accumulation = calculateAccumulation(accounts, profile, countryConfig);
  const [first] = calculateWithdrawals(
    accounts, profile, assumptions, accumulation, countryConfig, incomeStreams
  ).yearlyWithdrawals;
  if (!first) return 0;
  const spent = presentValue(
    first.afterTaxIncome - first.reinvestedAmount,
    first.age - profile.currentAge,
    assumptions.inflationRate
  );
  return Math.max(0, Math.round(spent / 1000) * 1000);
}

/** The yearly spending tested (today's dollars, after tax), before any later changes. */
export function riskSpending(plan: PlanInputs): number {
  const { assumptions } = plan;
  if (spendsAmount(assumptions)) return assumptions.annualSpending ?? 0;
  return assumptions.riskSpending ?? plannedSpending(plan);
}

/**
 * What the plan tested spends in its first year (today's dollars, after
 * tax). In a plan already retired a spending change may be in effect by
 * now, so this is not always the base amount.
 */
export function startingRiskSpending(plan: PlanInputs): number {
  const { assumptions, profile } = plan;
  if (!spendsAmount(assumptions)) return riskSpending(plan);
  return spendingAtAge(assumptions, effectiveRetirementAge(profile), profile.retirementAge);
}

/**
 * The plan the simulations run, or null when there is nothing to test: no
 * accounts, no years of retirement, or no spending. It always spends an
 * amount. A percentage of the portfolio shrinks with the portfolio, so
 * retiring ever earlier on ever less would look safe.
 */
export function toRiskPlan(plan: PlanInputs): RiskPlan | null {
  const { accounts, profile, assumptions, incomeStreams, country, scenario } = plan;
  if (accounts.length === 0 || profile.lifeExpectancy <= effectiveRetirementAge(profile)) return null;
  const spending = riskSpending(plan);
  const steps = spendsAmount(assumptions) ? assumptions.spendingSteps : [];
  if (spending <= 0 && !steps?.some(step => step.annualSpending > 0)) return null;
  return {
    accounts,
    profile,
    assumptions: { ...assumptions, spendingMode: 'amount', annualSpending: spending, spendingSteps: steps },
    incomeStreams,
    country,
    scenario,
  };
}

/**
 * Each history's growth factors, one per year from today. A factor multiplies
 * (1 + the return entered), and its median is 1: the return entered is the
 * typical compound growth, not the average of the yearly returns. Factors are
 * lognormal and independent from year to year. The seed is fixed, so the same
 * plan always gives the same answer and every retirement age meets the same
 * histories.
 */
export function marketHistories(deviation: number, count = SIMULATION_COUNT): number[][] {
  let state = SEED;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Box-Muller; 1 − random() is never 0.
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  return Array.from({ length: count }, () =>
    Array.from({ length: HISTORY_YEARS }, () => Math.exp(deviation * normal()))
  );
}

/** The age each history runs out at, null where the money lasts. */
export function depletionAges(plan: RiskPlan, histories: readonly (readonly number[])[]): (number | null)[] {
  const { profile, incomeStreams } = plan;
  const countryConfig = getCountryConfig(plan.country);
  const { accounts, assumptions } = resolvePlanInputs(
    plan.accounts, profile, plan.assumptions, countryConfig, plan.scenario
  );
  return histories.map(history => {
    const accumulation = calculateAccumulation(accounts, profile, countryConfig, history);
    return calculateWithdrawals(
      accounts, profile, assumptions, accumulation, countryConfig, incomeStreams, history, true
    ).portfolioDepletionAge;
  });
}

/**
 * The histories a plan runs through. Kept from call to call, since a plan is
 * tested in many small batches.
 */
let cached: { deviation: number; histories: number[][] } | null = null;
export function planHistories(plan: RiskPlan): number[][] {
  const { deviation } = MARKET_SWINGS[plan.assumptions.marketSwings ?? DEFAULT_MARKET_SWINGS];
  if (cached?.deviation !== deviation) cached = { deviation, histories: marketHistories(deviation) };
  return cached.histories;
}

/** Runs a plan through its histories: across workers in the app (riskPool), directly in tests. */
export type Simulate = (plan: RiskPlan) => Promise<(number | null)[]>;

const share = <T>(values: T[], test: (value: T) => boolean) => values.filter(test).length / values.length;
const lastingShare = (ranOut: (number | null)[]) => share(ranOut, age => age === null);

/** The plan's own chance, and the chance it is still covered at each age. */
export async function simulatePlan(plan: RiskPlan, simulate: Simulate): Promise<RiskResult> {
  const { profile } = plan;
  const planned = await simulate(plan);
  const survival: AgeChance[] = [];
  for (let age = effectiveRetirementAge(profile); age <= profile.lifeExpectancy; age++) {
    survival.push({ age, chance: share(planned, ranOut => ranOut === null || ranOut > age) });
  }
  const retired = profile.retirementAge <= profile.currentAge;
  return { chance: lastingShare(planned), survival, ages: retired ? [] : null, lowerReturnsChance: null };
}

/** The plan's chance if every return turns out LOWER_RETURNS_BY less than entered. */
export async function simulateLowerReturns(plan: RiskPlan, simulate: Simulate): Promise<number> {
  const { accounts, assumptions } = plan;
  return lastingShare(await simulate({
    ...plan,
    accounts: accounts.map(account => ({ ...account, returnRate: account.returnRate - LOWER_RETURNS_BY })),
    assumptions: { ...assumptions, retirementReturnRate: assumptions.retirementReturnRate - LOWER_RETURNS_BY },
  }));
}

/**
 * The chance at the retirement ages either side of the planned one, whose
 * chance is `chance`, going out each way until it is clearly high or low.
 * Both directions run at once, which keeps more workers busy.
 *
 * `onProgress` gets the share done, 0 to 1, after each age. How many ages it
 * takes isn't known ahead, so the share is judged by how near each direction
 * is to stopping. It never goes down.
 */
export async function simulateAges(
  plan: RiskPlan,
  chance: number,
  simulate: Simulate,
  onProgress: (done: number) => void = () => {}
): Promise<AgeChance[]> {
  const { profile } = plan;
  const { retirementAge } = profile;
  const done = [0, 0];

  // Ages in one direction, nearest first. It stops at `last` or, past the
  // ages always tested, once the chance has reached `enough`.
  const go = async (direction: 0 | 1, last: number, enough: number, isEnough: (chance: number) => boolean) => {
    const step = direction === 0 ? -1 : 1;
    const most = (last - retirementAge) * step;
    const tested: AgeChance[] = [];
    let reached = chance;
    for (let away = 1; away <= most; away++) {
      if (away > MIN_YEARS_AWAY && isEnough(reached)) break;
      const age = retirementAge + away * step;
      reached = lastingShare(await simulate({ ...plan, profile: { ...profile, retirementAge: age } }));
      tested.push({ age, chance: reached });
      const toGo = Math.abs(enough - chance);
      const byChance = toGo > 0 ? Math.abs(reached - chance) / toGo : 1;
      const share = Math.max(away / most, Math.min(away / MIN_YEARS_AWAY, byChance, 1));
      done[direction] = Math.max(done[direction], share);
      onProgress((done[0] + done[1]) / 2);
    }
    done[direction] = 1;
    onProgress((done[0] + done[1]) / 2);
    return tested;
  };

  const [earlier, later] = await Promise.all([
    go(0, Math.max(profile.currentAge, retirementAge - MAX_YEARS_AWAY), LOW_ENOUGH, c => c < LOW_ENOUGH),
    go(
      1,
      Math.min(latestRetirementAge(profile.lifeExpectancy), retirementAge + MAX_YEARS_AWAY),
      HIGH_ENOUGH,
      c => c >= HIGH_ENOUGH
    ),
  ]);
  return [...earlier.reverse(), { age: retirementAge, chance }, ...later];
}
