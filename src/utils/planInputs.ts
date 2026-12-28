import type { Account, Assumptions, Profile, ReturnScenario } from '../types';
import type { CountryConfig } from '../countries';
import { withEmployerSubAccounts } from './employerSubAccounts';
import { applyReturnScenario } from './returnScenarios';
import { withWithdrawalAge } from './withdrawalDefaults';

/**
 * The accounts and assumptions the results compute from, given the plan as
 * entered: default withdrawal ages filled in (they follow the retirement
 * age), a Roth 401(k)'s pre-tax employer balance added, and every return
 * shifted by the return scenario. The page and the plan-fix searches share
 * it, so a fix shown is what typing it into the form gives.
 */
export function resolvePlanInputs(
  accounts: Account[],
  profile: Profile,
  assumptions: Assumptions,
  countryConfig: CountryConfig,
  scenario: ReturnScenario
): { accounts: Account[]; assumptions: Assumptions } {
  const withAges = accounts.map(account => withWithdrawalAge(account, profile, countryConfig));
  return applyReturnScenario(withEmployerSubAccounts(withAges), assumptions, scenario);
}
