import type { Account } from '../types';
import { acceptsEmployerContributions } from './employerContributions';
import { USConfig } from '../countries/usa';

/** Id suffix of the generated balance that holds a Roth 401(k)'s employer money. */
const EMPLOYER_SUFFIX = '~employer';

/** Id of the pre-tax employer balance generated for a Roth 401(k). */
export function employerSubAccountId(accountId: string): string {
  return `${accountId}${EMPLOYER_SUFFIX}`;
}

function hasEmployerContributions(account: Account): boolean {
  return (
    acceptsEmployerContributions(account) &&
    (!!account.employer || (!!account.employerMatchPercent && !!account.employerMatchLimit))
  );
}

/**
 * True when a Roth 401(k)'s employer contributions go into a separate
 * pre-tax balance, as most plans do. `employerContributionsRoth` opts into
 * Roth employer contributions, which SECURE 2.0 allows plans to offer.
 */
export function routesEmployerPretax(account: Account): boolean {
  return (
    account.type === 'roth_401k' &&
    account.employerContributionsRoth !== true &&
    hasEmployerContributions(account)
  );
}

/** The first whole age a traditional 401(k) is drawn without the 10% penalty (60). */
const PENALTY_FREE_AGE = Math.ceil(USConfig.getPenaltyInfo('traditional_401k').penaltyAge);

/**
 * The generated pre-tax balance's withdrawal rules. Without a start age
 * chosen for the Roth 401(k) it has none, so it gets a traditional 401(k)'s
 * default (the penalty-free age). A chosen age at or past the penalty-free
 * age applies to the whole plan, employer money included. An earlier one
 * is not copied: it draws the Roth money early, which is penalty-free, and
 * would draw the pre-tax money early too, paying the 10% penalty.
 */
function subAccountWithdrawalRules(account: Account): Pick<Account, 'withdrawalRules'> {
  const startAge = account.withdrawalRules?.startAge;
  return startAge !== undefined && startAge >= PENALTY_FREE_AGE
    ? { withdrawalRules: { ...account.withdrawalRules, startAge } }
    : {};
}

/**
 * The accounts the projection runs on: the plan's accounts, each Roth 401(k)
 * whose employer money is pre-tax followed by a generated traditional 401(k)
 * that receives that money. The generated account starts empty (today's
 * balance is taken as all Roth), shares the parent's return, takes its
 * withdrawal age as subAccountWithdrawalRules says, and is marked with
 * `employerFundsFor` so the projection pays it the parent's employer
 * contribution. Accounts without one come back unchanged.
 */
export function withEmployerSubAccounts(accounts: Account[]): Account[] {
  if (!accounts.some(routesEmployerPretax)) return accounts;
  return accounts.flatMap(account => {
    if (!routesEmployerPretax(account)) return [account];
    const subAccount: Account = {
      id: employerSubAccountId(account.id),
      name: `${account.name} – employer (pre-tax)`,
      type: 'traditional_401k',
      balance: 0,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: account.returnRate,
      ...subAccountWithdrawalRules(account),
      employerFundsFor: account.id,
      // Limits are per person: the employer money counts with its owner's.
      ...(account.spouse ? { spouse: true } : {}),
    };
    return [account, subAccount];
  });
}
