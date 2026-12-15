import type { Account, AccountWithdrawalRules, Profile } from '../types';
import type { CountryConfig } from '../countries';
import { currentCalendarYear } from './constants';

/**
 * An age well before any statutory minimum-withdrawal age (US RMDs, the
 * Canadian RRIF conversion), used to tell which accounts owe a minimum at
 * every age.
 */
const EARLY_TEST_AGE = 50;

/**
 * True for an account that owes a minimum withdrawal every year, at any age:
 * a Canadian RRIF or LIF the holder already has (an RRSP or LIRA owes none
 * until it converts at 71). Its withdrawals must start from retirement.
 */
export function owesMinimumEveryYear(account: Account, countryConfig: CountryConfig, birthYear: number): boolean {
  return (
    countryConfig.isTraditionalAccount(account.type) &&
    countryConfig.getMinimumWithdrawal(EARLY_TEST_AGE, 100000, account.type, birthYear) > 0
  );
}

/**
 * Get the default withdrawal start age for an account
 *
 * This applies smart defaults based on account type:
 * - Traditional accounts default to penalty-free age (60 for US)
 * - Other accounts default to retirement age
 * - All defaults are capped at RMD age if applicable
 * - An account that owes a minimum every year (a Canadian RRIF or LIF)
 *   defaults to the retirement age
 *
 * @param account - The account to get default for
 * @param retirementAge - User's planned retirement age
 * @param countryConfig - Country configuration
 * @param birthYear - User's birth year; determines the RMD start age
 *   (US: 73 if born before 1960, 75 otherwise; Canada: 72)
 * @returns Default withdrawal start age
 */
export function getDefaultWithdrawalAge(
  account: Account,
  retirementAge: number,
  countryConfig: CountryConfig,
  birthYear: number
): number {
  if (owesMinimumEveryYear(account, countryConfig, birthYear)) return retirementAge;

  const penaltyInfo = countryConfig.getPenaltyInfo(account.type);

  // Get RMD age for this account type (if applicable)
  // Check if account requires RMDs by seeing if getMinimumWithdrawal returns > 0 at RMD age
  let rmdAge: number | undefined;
  if (countryConfig.isTraditionalAccount(account.type)) {
    const testAge = countryConfig.getRMDStartAge(birthYear);
    const testRmd = countryConfig.getMinimumWithdrawal(testAge, 100000, account.type, birthYear);
    if (testRmd > 0) {
      rmdAge = testAge;
    }
  }

  // For accounts with penalties, default to penalty-free age
  if (penaltyInfo.appliesToAccountType) {
    // Round up penalty age (59.5 -> 60 to avoid confusion)
    const penaltyFreeAge = Math.ceil(penaltyInfo.penaltyAge);
    return rmdAge ? Math.min(penaltyFreeAge, rmdAge) : penaltyFreeAge;
  }

  // For no-penalty accounts, default to retirement age
  return rmdAge ? Math.min(retirementAge, rmdAge) : retirementAge;
}

/**
 * Get the maximum allowed withdrawal age for an account
 * (enforces RMD constraint)
 *
 * @param account - The account to check
 * @param lifeExpectancy - User's life expectancy
 * @param countryConfig - Country configuration
 * @param birthYear - User's birth year; determines the RMD start age
 * @param retirementAge - The (effective) retirement age. An account that
 *   owes a minimum every year (a Canadian RRIF or LIF) can't start later
 *   than this; without it, such an account is capped at the first-minimum
 *   age, as before.
 * @returns Maximum withdrawal age
 */
export function getMaxWithdrawalAge(
  account: Account,
  lifeExpectancy: number,
  countryConfig: CountryConfig,
  birthYear: number,
  retirementAge?: number
): number {
  if (retirementAge !== undefined && owesMinimumEveryYear(account, countryConfig, birthYear)) {
    return Math.min(retirementAge, lifeExpectancy);
  }

  // Check if this account type requires RMDs
  if (countryConfig.isTraditionalAccount(account.type)) {
    const rmdAge = countryConfig.getRMDStartAge(birthYear);
    const testRmd = countryConfig.getMinimumWithdrawal(rmdAge, 100000, account.type, birthYear);
    if (testRmd > 0) {
      return rmdAge; // Cannot delay withdrawal past RMD age
    }
  }

  // Otherwise, can delay until life expectancy
  return lifeExpectancy;
}

/**
 * Approximate birth year from the user's current age. Off by at most one
 * year (depending on whether their birthday has passed), which only matters
 * for the RMD-age boundary cohort (born ~1959/1960).
 */
export function birthYearFromAge(currentAge: number): number {
  return currentCalendarYear() - currentAge;
}

/**
 * The account with its withdrawal start age filled in: the one the user
 * chose, or else the default for its type, which follows the retirement age.
 * For the results only: the stored plan keeps `withdrawalRules` only where
 * the user chose an age, so the default keeps following the profile and
 * saved plan files don't freeze it.
 */
export function withWithdrawalAge(
  account: Account,
  profile: Pick<Profile, 'retirementAge' | 'currentAge'>,
  countryConfig: CountryConfig
): Account {
  if (account.withdrawalRules) return account;
  const startAge = getDefaultWithdrawalAge(
    account,
    profile.retirementAge,
    countryConfig,
    birthYearFromAge(profile.currentAge)
  );
  return { ...account, withdrawalRules: { startAge } };
}

/**
 * The withdrawal rules to store for an age entered in the account form:
 * none when it is the default, which isn't a choice and should keep
 * following the retirement age.
 */
export function chosenWithdrawalRules(
  startAge: number | undefined,
  defaultAge: number
): AccountWithdrawalRules | undefined {
  return startAge === undefined || startAge === defaultAge ? undefined : { startAge };
}
