import type { Account, RetirementResult } from '../types';
import { getTaxTreatment } from '../types';
import type { CountryConfig } from '../countries';

/** Marks the generated account's id; scenario import refuses ids holding it. */
export const REINVESTED_ID_MARKER = '~reinvested';

/**
 * The taxable account minimum withdrawals (RMDs, RRIF minimums) beyond the
 * year's spending are put back into: the plan's first one, or null when it
 * has none and the engine must generate one.
 */
export function findReinvestmentAccount(accounts: Account[]): Account | null {
  return accounts.find(account => getTaxTreatment(account.type) === 'taxable') ?? null;
}

/** The taxable account the engine opens for a plan without one. */
export function createReinvestmentAccount(countryConfig?: CountryConfig): Account {
  const isCanada = countryConfig?.code === 'CA';
  return {
    id: REINVESTED_ID_MARKER,
    name: isCanada ? 'Reinvested RRIF minimums' : 'Reinvested RMDs',
    type: isCanada ? 'non_registered' : 'taxable',
    balance: 0,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0, // Unused: retirement balances earn the retirement return.
  };
}

/**
 * The accounts a retirement result has balances for: the plan's, and the
 * generated one when the engine opened it. Retirement charts and tables use
 * this so their columns add up to the totals.
 */
export function retirementAccounts(accounts: Account[], result: RetirementResult): Account[] {
  return result.reinvestmentAccount ? [...accounts, result.reinvestmentAccount] : accounts;
}
