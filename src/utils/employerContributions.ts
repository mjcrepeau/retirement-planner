import { Account, EmployerContribution, MatchTier, is401k } from '../types';

/** Account types that can receive employer contributions at all. */
export function acceptsEmployerContributions(account: Pick<Account, 'type'>): boolean {
  return is401k(account.type) || account.type === 'employer_rrsp';
}

/** True when contributions should be read as a share of salary. */
export function usesSalaryPercent(account: Account, salary: number): boolean {
  return account.contributionMode === 'salaryPercent' && salary > 0;
}

export interface EmployerContributionBreakdown {
  flat: number;
  match: number;
  total: number;
}

const NONE: EmployerContributionBreakdown = { flat: 0, match: 0, total: 0 };

/**
 * Tiers sorted by their upper bound, dropping empty or malformed ones, so the
 * slices they cover are well defined however they were entered.
 */
export function normalizeTiers(tiers: MatchTier[]): MatchTier[] {
  return tiers
    .filter(tier => tier.rate > 0 && tier.upToPercent > 0)
    .sort((a, b) => a.upToPercent - b.upToPercent);
}

/**
 * The match under a tiered formula, as a share of salary, for an employee
 * contributing `employeePercent` of salary. Each tier matches its `rate` on
 * the slice of contributions between the previous tier's bound and its own.
 */
export function matchPercentOfSalary(tiers: MatchTier[], employeePercent: number): number {
  let previousBound = 0;
  let match = 0;
  for (const tier of normalizeTiers(tiers)) {
    const slice = Math.max(0, Math.min(employeePercent, tier.upToPercent) - previousBound);
    match += slice * tier.rate;
    previousBound = Math.max(previousBound, tier.upToPercent);
  }
  return match;
}

/** The most an employer's formula can add, as a share of salary. */
export function maxEmployerPercent(employer: EmployerContribution): number {
  const tiers = normalizeTiers(employer.matchTiers);
  const highestBound = tiers.length > 0 ? tiers[tiers.length - 1].upToPercent : 0;
  return employer.flatPercent + matchPercentOfSalary(tiers, highestBound);
}

/** The employee contribution that captures the full match, as a share of salary. */
export function fullMatchPercent(employer: EmployerContribution): number {
  const tiers = normalizeTiers(employer.matchTiers);
  return tiers.length > 0 ? tiers[tiers.length - 1].upToPercent : 0;
}

/**
 * The employer's contribution for one year.
 *
 * With a salary-based formula (`account.employer`) and a salary, it is the
 * flat share of salary plus the tiered match on the employee's contribution,
 * the match capped by `annualMatchCap` when set. Without a salary it falls
 * back to the older contribution-based match, which is what the form shows and
 * edits then: `employerMatchPercent` of the contribution, up to
 * `employerMatchLimit` dollars. An account can hold both, e.g. a match
 * converted to a formula when a salary was entered and then cleared.
 */
export function calculateEmployerContribution(
  account: Account,
  employeeContribution: number,
  salary: number
): EmployerContributionBreakdown {
  if (!acceptsEmployerContributions(account)) return NONE;

  if (account.employer && salary > 0) {
    const { flatPercent, matchTiers, annualMatchCap } = account.employer;
    const flat = Math.max(0, flatPercent) * salary;
    let match = matchPercentOfSalary(matchTiers, employeeContribution / salary) * salary;
    if (annualMatchCap !== undefined && annualMatchCap > 0) {
      match = Math.min(match, annualMatchCap);
    }
    return { flat, match, total: flat + match };
  }

  if (!account.employerMatchPercent || !account.employerMatchLimit) return NONE;
  const match = Math.min(
    employeeContribution * account.employerMatchPercent,
    account.employerMatchLimit
  );
  return { flat: 0, match, total: match };
}

/**
 * Express an older contribution-based match as an equivalent salary-based
 * formula at today's salary: matching `rate` of contributions up to a dollar
 * limit is the same as matching `rate` up to limit ÷ (rate × salary) of pay.
 * Returns undefined when there is nothing to convert.
 */
export function convertLegacyMatch(
  account: Pick<Account, 'employerMatchPercent' | 'employerMatchLimit'>,
  salary: number
): EmployerContribution | undefined {
  const rate = account.employerMatchPercent ?? 0;
  const limit = account.employerMatchLimit ?? 0;
  if (rate <= 0 || limit <= 0 || salary <= 0) return undefined;
  // Rounded to a tenth of a percent, the precision the form shows.
  const upToPercent = Math.round((limit / (rate * salary)) * 1000) / 1000;
  return { flatPercent: 0, matchTiers: [{ rate, upToPercent }] };
}
