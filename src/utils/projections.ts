import {
  Account,
  Profile,
  AccumulationResult,
  YearlyAccountBalance,
  getTaxTreatment,
} from '../types';
import type { CountryConfig } from '../countries';
import { calculateEmployerContribution, usesSalaryPercent } from './employerContributions';
import { DEFAULT_SALARY_GROWTH, currentCalendarYear } from './constants';

/**
 * The age the withdrawal phase starts: the planned retirement age, or today's
 * age for a plan that is already retired (a retirement age in the past would
 * otherwise put the first retirement years in past calendar years).
 */
export function effectiveRetirementAge(profile: Pick<Profile, 'currentAge' | 'retirementAge'>): number {
  return Math.max(profile.retirementAge, profile.currentAge);
}

/** Projected salary for the year `yearIndex` years from now (0 = this year). */
export function salaryForYear(profile: Profile, yearIndex: number): number {
  const salary = profile.salary ?? 0;
  if (salary <= 0) return 0;
  return salary * Math.pow(1 + (profile.salaryGrowthRate ?? DEFAULT_SALARY_GROWTH), yearIndex);
}

/**
 * The pay an account's percent-of-pay contribution and employer formula use
 * in the year `yearIndex` years from now: the account's own salary when it
 * has one (a spouse's 401(k)), otherwise the profile's.
 */
export function accountSalaryForYear(account: Account, profile: Profile, yearIndex: number): number {
  if (account.salary === undefined || account.salary <= 0) return salaryForYear(profile, yearIndex);
  const growth = account.salaryGrowthRate ?? profile.salaryGrowthRate ?? DEFAULT_SALARY_GROWTH;
  return account.salary * Math.pow(1 + growth, yearIndex);
}

/**
 * True when the account is still being contributed to at `age`: always,
 * unless it sets an age at which contributions end.
 */
export function isContributingAt(account: Account, age: number): boolean {
  return account.contributionEndAge === undefined || age < account.contributionEndAge;
}

/**
 * Your own contribution to an account in the year `yearIndex` years from now:
 * a share of that year's salary in percent-of-pay mode, otherwise the annual
 * amount grown by the contribution growth rate.
 */
export function employeeContributionForYear(
  account: Account,
  salary: number,
  yearIndex: number
): number {
  if (usesSalaryPercent(account, salary)) {
    return Math.max(0, account.contributionPercent ?? 0) * salary;
  }
  return account.annualContribution * Math.pow(1 + account.contributionGrowthRate, yearIndex);
}

/**
 * Project account growth during accumulation phase. `growthFactors` (risk
 * modeling) multiplies every balance's growth in the year i years from now
 * by its i-th entry; without it returns are the same every year.
 */
export function calculateAccumulation(
  accounts: Account[],
  profile: Profile,
  countryConfig: CountryConfig,
  growthFactors?: readonly number[]
): AccumulationResult {
  const yearsToRetirement = effectiveRetirementAge(profile) - profile.currentAge;
  const currentYear = currentCalendarYear();

  const balances: Record<string, number> = {};
  // Taxable accounts: track cost basis (starting basis + contributions) so
  // the withdrawal phase can compute the gains portion of withdrawals.
  const costBasis: Record<string, number> = {};

  accounts.forEach(account => {
    balances[account.id] = account.balance;
    if (getTaxTreatment(account.type) === 'taxable') {
      // Default: today's balance is all basis (no unrealized gains yet).
      costBasis[account.id] = Math.min(account.costBasis ?? account.balance, account.balance);
    }
  });

  const yearlyBalances: YearlyAccountBalance[] = [];

  // Row i is the start of the year i years from now. Its contributions are
  // the ones made during that year, so they show up in the next row's
  // balance. Retirement age starts no working year, so its row records none;
  // otherwise totals summed over the rows would count one year too many.
  for (let i = 0; i <= yearsToRetirement; i++) {
    const working = i < yearsToRetirement;
    const salary = working ? salaryForYear(profile, i) : 0;
    const contributions: Record<string, number> = {};
    const employerContributions: Record<string, number> = {};

    accounts.forEach(account => {
      const contributing = working && isContributingAt(account, profile.currentAge + i);
      const pay = contributing ? accountSalaryForYear(account, profile, i) : 0;
      const own = contributing ? employeeContributionForYear(account, pay, i) : 0;
      contributions[account.id] = own;
      employerContributions[account.id] = contributing
        ? calculateEmployerContribution(account, own, pay).total
        : 0;
    });
    // A Roth 401(k)'s pre-tax employer money lands in its generated balance
    // (withEmployerSubAccounts) rather than in the Roth account itself.
    accounts.forEach(account => {
      const parentId = account.employerFundsFor;
      if (!parentId || !(parentId in employerContributions)) return;
      employerContributions[account.id] = employerContributions[parentId];
      employerContributions[parentId] = 0;
    });

    yearlyBalances.push({
      age: profile.currentAge + i,
      year: currentYear + i,
      balances: { ...balances },
      totalBalance: Object.values(balances).reduce((sum, b) => sum + b, 0),
      contributions,
      employerContributions,
      salary,
    });

    if (!working) break;

    // The year's return on the starting balance, then its contributions.
    accounts.forEach(account => {
      const added = contributions[account.id] + employerContributions[account.id];
      balances[account.id] = balances[account.id] * (1 + account.returnRate) * (growthFactors?.[i] ?? 1) + added;
      // Contributions to taxable accounts are after-tax money: add to basis
      if (account.id in costBasis) {
        costBasis[account.id] += added;
      }
    });
  }

  // Calculate breakdown by country-specific groupings
  const breakdownByGroup: Record<string, number> = {};
  const accountGroupings = countryConfig.getAccountGroupings();

  // Initialize all groups to 0
  accountGroupings.forEach(group => {
    breakdownByGroup[group.id] = 0;
  });

  // Sum up balances for each group
  accounts.forEach(account => {
    const accountType = account.type;
    // Find which group this account belongs to
    const group = accountGroupings.find(g => g.accountTypes.includes(accountType));
    if (group) {
      breakdownByGroup[group.id] += balances[account.id];
    }
  });

  return {
    yearlyBalances,
    finalBalances: { ...balances },
    totalAtRetirement: Object.values(balances).reduce((sum, b) => sum + b, 0),
    breakdownByGroup,
    finalCostBasis: { ...costBasis },
  };
}
