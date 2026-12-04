import type {
  Account,
  AccumulationResult,
  Assumptions,
  IncomeStream,
  Profile,
} from '../types';
import type { CountryConfig } from '../countries';
import { calculateWithdrawals } from './withdrawals';
import { spendsAmount } from './spending';

/** The search stops once the bracket is within this share of the answer. */
const PRECISION = 0.0005;
/** Dollars of shortfall treated as rounding, not as running out. */
const SHORTFALL_TOLERANCE = 1;
/** Beyond this many times the projected portfolio, report no answer. */
const MAX_SCALE = 1000;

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
 * The portfolio needed at retirement (nominal dollars) for spending to last
 * through life expectancy, in the "amount" spending mode.
 *
 * It reruns the whole retirement simulation (taxes, minimum withdrawals,
 * income streams, account start ages) with the projected balances scaled up
 * or down, keeping the same mix of accounts, and finds the smallest scale
 * with no year short of its spending. Returns null outside the amount mode,
 * with no projected portfolio to scale, or when no portfolio up to
 * MAX_SCALE times the projection would last (accounts that can't be drawn
 * in time, for instance).
 */
export function calculateRequiredPortfolio(
  accounts: Account[],
  profile: Profile,
  assumptions: Assumptions,
  accumulation: AccumulationResult,
  countryConfig: CountryConfig,
  incomeStreams: IncomeStream[]
): number | null {
  if (!spendsAmount(assumptions)) return null;
  const projected = accumulation.totalAtRetirement;
  if (projected <= 0) return null;

  // "Lasts" means no year falls short of its spending. (The engine's
  // depletion age also flags a year that starts with an empty portfolio,
  // even when income covers all of it.)
  const lasts = (scale: number) =>
    calculateWithdrawals(
      accounts,
      profile,
      assumptions,
      scaleAccumulation(accumulation, scale),
      countryConfig,
      incomeStreams
    ).yearlyWithdrawals.every(year => year.spendingShortfall <= SHORTFALL_TOLERANCE);

  if (lasts(0)) return 0; // Income alone covers spending.

  let low = 0;
  let high = 1;
  while (!lasts(high)) {
    low = high;
    high *= 2;
    if (high > MAX_SCALE) return null;
  }
  // Relative precision, with a floor so an answer near zero still settles.
  while (high - low > PRECISION * Math.max(high, 0.01)) {
    const mid = (low + high) / 2;
    if (lasts(mid)) high = mid;
    else low = mid;
  }
  return high * projected;
}
