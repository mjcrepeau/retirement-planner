import type { Account } from '../types';
import { acceptsEmployerContributions } from './employerContributions';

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

/**
 * The accounts the projection runs on: the plan's accounts, each Roth 401(k)
 * whose employer money is pre-tax followed by a generated traditional 401(k)
 * that receives that money. The generated account starts empty (today's
 * balance is taken as all Roth), shares the parent's return and withdrawal
 * age, and is marked with `employerFundsFor` so the projection pays it the
 * parent's employer contribution. Accounts without one come back unchanged.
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
      withdrawalRules: account.withdrawalRules,
      employerFundsFor: account.id,
      // Limits are per person: the employer money counts with its owner's.
      ...(account.spouse ? { spouse: true } : {}),
    };
    return [account, subAccount];
  });
}
