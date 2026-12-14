import type { Account, Profile } from '../types';
import type { CountryCode } from '../countries';

/**
 * Whether the plan is a couple's: US married filing jointly, or Canada taxed
 * as a couple. Only a couple's plan asks whose an account is; an account's
 * `spouse` flag is kept when the plan stops being a couple (switching to
 * single), but ignored until it is one again.
 */
export function isCouplePlan(
  profile: Pick<Profile, 'filingStatus' | 'incomeSplitting'>,
  country: CountryCode
): boolean {
  return country === 'US' ? profile.filingStatus === 'married_filing_jointly' : !!profile.incomeSplitting;
}

/** Whether an account counts as the spouse's in a plan that is (or isn't) a couple's. */
export function isSpouseAccount(account: Pick<Account, 'spouse'>, couple: boolean): boolean {
  return couple && !!account.spouse;
}
