import { useMemo } from 'react';
import { Account, Profile, Assumptions, AccumulationResult, RetirementResult, IncomeStream } from '../types';
import { calculateAccumulation, effectiveRetirementAge } from '../utils/projections';
import { calculateWithdrawals } from '../utils/withdrawals';
import { calculateRequiredPortfolio } from '../utils/requiredPortfolio';
import type { CountryConfig } from '../countries';

interface UseRetirementCalcResult {
  accumulation: AccumulationResult;
  retirement: RetirementResult;
  /**
   * Portfolio needed at retirement (nominal) for spending to last through
   * life expectancy. Only in the "amount" spending mode; null otherwise.
   */
  requiredPortfolio: number | null;
}

const EMPTY_RETIREMENT: RetirementResult = {
  yearlyWithdrawals: [],
  portfolioDepletionAge: null,
  lifetimeTaxesPaid: 0,
  sustainableMonthlyWithdrawal: 0,
  sustainableAnnualWithdrawal: 0,
  accountDepletionAges: {},
};

/**
 * True when the plan has years of retirement to show: life expectancy later
 * than the age retirement starts. The page asks for the ages to be fixed
 * otherwise (AgesCallout) and shows no retirement figures, though the engine
 * itself would simulate the single year when the two ages are equal.
 */
export function hasRetirementYears(profile: Profile): boolean {
  return profile.lifeExpectancy > effectiveRetirementAge(profile);
}

/**
 * The retirement phase for the plan's accounts. It runs whenever there are
 * accounts and years of retirement, even with nothing projected at
 * retirement: income streams are still paid and taxed, and spending they
 * don't cover shows as running out.
 */
export function calculateRetirementPhase(
  accounts: Account[],
  profile: Profile,
  assumptions: Assumptions,
  accumulation: AccumulationResult,
  countryConfig: CountryConfig,
  incomeStreams: IncomeStream[]
): RetirementResult {
  if (accounts.length === 0 || !hasRetirementYears(profile)) return EMPTY_RETIREMENT;
  return calculateWithdrawals(accounts, profile, assumptions, accumulation, countryConfig, incomeStreams);
}

export function useRetirementCalc(
  accounts: Account[],
  profile: Profile,
  assumptions: Assumptions,
  countryConfig: CountryConfig,
  incomeStreams: IncomeStream[]
): UseRetirementCalcResult {
  const accumulation = useMemo(() => {
    if (accounts.length === 0) {
      return {
        yearlyBalances: [],
        finalBalances: {},
        totalAtRetirement: 0,
        breakdownByGroup: {},
        finalCostBasis: {},
      };
    }
    return calculateAccumulation(accounts, profile, countryConfig);
  }, [accounts, profile, countryConfig]);

  const retirement = useMemo(
    () => calculateRetirementPhase(accounts, profile, assumptions, accumulation, countryConfig, incomeStreams),
    [accounts, profile, assumptions, accumulation, countryConfig, incomeStreams]
  );

  const requiredPortfolio = useMemo(
    () =>
      accounts.length === 0 || !hasRetirementYears(profile)
        ? null
        : calculateRequiredPortfolio(
            accounts,
            profile,
            assumptions,
            accumulation,
            countryConfig,
            incomeStreams
          ),
    [accounts, profile, assumptions, accumulation, countryConfig, incomeStreams]
  );

  return { accumulation, retirement, requiredPortfolio };
}
