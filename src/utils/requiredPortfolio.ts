import type {
  Account,
  AccumulationResult,
  Assumptions,
  IncomeStream,
  Profile,
} from '../types';
import type { CountryConfig } from '../countries';
import { calculateWithdrawals } from './withdrawals';
import { spendingAtAge, spendsAmount } from './spending';
import { effectiveRetirementAge } from './projections';

/**
 * The search stops once the bracket is within this share of the answer, or
 * within MIN_PRECISION dollars of it for a small answer.
 */
const PRECISION = 0.0005;
const MIN_PRECISION = 1;
/**
 * The search gives up past this many times the lifetime spending (nominal,
 * summed over the retirement years), grown further for a negative retirement
 * return. A portfolio that large not lasting means no portfolio would.
 */
const MAX_NEED_MULTIPLE = 100;

function scaleAccumulation(result: AccumulationResult, scale: number): AccumulationResult {
  const scaleRecord = (record: Record<string, number> = {}) =>
    Object.fromEntries(Object.entries(record).map(([id, value]) => [id, value * scale]));
  return {
    ...result,
    finalBalances: scaleRecord(result.finalBalances),
    finalCostBasis: scaleRecord(result.finalCostBasis),
    totalAtRetirement: result.totalAtRetirement * scale,
  };
}

/**
 * Spending summed over the retirement years, in each year's dollars. Changes
 * dated at or before the plan's retirement age are ignored, as the engine
 * ignores them; counting one (say a $0 change) would shrink the search's
 * upper bound below the real need.
 */
function lifetimeSpending(profile: Profile, assumptions: Assumptions): number {
  let total = 0;
  for (let age = effectiveRetirementAge(profile); age <= profile.lifeExpectancy; age++) {
    total += spendingAtAge(assumptions, age, profile.retirementAge) *
      Math.pow(1 + assumptions.inflationRate, age - profile.currentAge);
  }
  return total;
}

/**
 * The balances the search scales. Normally the projection itself. With
 * nothing projected there is no mix to keep, so the total is split equally
 * across the plan's accounts (taxable ones taken as all basis, no gains).
 */
function baseMix(accounts: Account[], accumulation: AccumulationResult, total: number): AccumulationResult {
  if (accumulation.totalAtRetirement > 0) return accumulation;
  const share = total / accounts.length;
  const finalBalances = Object.fromEntries(accounts.map(account => [account.id, share]));
  return {
    ...accumulation,
    finalBalances,
    finalCostBasis: { ...finalBalances },
    totalAtRetirement: total,
  };
}

/**
 * The portfolio needed at retirement (nominal dollars) for spending to last
 * through life expectancy, in the "amount" spending mode.
 *
 * It reruns the whole retirement simulation (taxes, minimum withdrawals,
 * income streams, account start ages) with the projected balances scaled up
 * or down, keeping the same mix of accounts, and finds the smallest scale
 * with no year short of its spending. Returns null outside the amount mode,
 * without accounts, or when even a portfolio many times the lifetime
 * spending would not last (MAX_NEED_MULTIPLE).
 */
export function calculateRequiredPortfolio(
  accounts: Account[],
  profile: Profile,
  assumptions: Assumptions,
  accumulation: AccumulationResult,
  countryConfig: CountryConfig,
  incomeStreams: IncomeStream[]
): number | null {
  if (!spendsAmount(assumptions) || accounts.length === 0) return null;
  const need = lifetimeSpending(profile, assumptions);
  const base = baseMix(accounts, accumulation, need);
  const baseTotal = base.totalAtRetirement;

  // "Lasts" means no year falls short of its spending by more than
  // SHORTFALL_TOLERANCE, which is what the engine's depletion age reports.
  const lasts = (scale: number) =>
    calculateWithdrawals(
      accounts,
      profile,
      assumptions,
      scaleAccumulation(base, scale),
      countryConfig,
      incomeStreams
    ).portfolioDepletionAge === null;

  if (lasts(0)) return 0; // Income alone covers spending.
  if (baseTotal <= 0) return null;

  // A negative return shrinks what's left each year, so allow for it.
  const years = Math.max(0, profile.lifeExpectancy - effectiveRetirementAge(profile));
  const growth = Math.pow(1 + assumptions.retirementReturnRate, years);
  const limit = MAX_NEED_MULTIPLE * need / Math.min(1, Math.max(growth, 1e-6));

  let low = 0;
  let high = 1;
  while (!lasts(high)) {
    low = high;
    high *= 2;
    if (high * baseTotal > limit) return null;
  }
  // Precision relative to the answer in dollars, with a $1 floor so an
  // answer near zero still settles. (A floor on the scale instead fixed it
  // at a share of the projection, several percent of a small answer.)
  while ((high - low) * baseTotal > Math.max(PRECISION * high * baseTotal, MIN_PRECISION)) {
    const mid = (low + high) / 2;
    if (lasts(mid)) high = mid;
    else low = mid;
  }
  return high * baseTotal;
}
