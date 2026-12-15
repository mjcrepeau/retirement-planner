import type { Account, AccountType, AccumulationResult, HsaCoverage, Profile } from '../../types';
import { isCouplePlan } from '../../utils/couple';
import { formatCurrency } from '../../utils/format';
import { TAX_DATA_YEAR } from './constants';

/**
 * IRS contribution limits for TAX_DATA_YEAR (2027: IRS Notice 2026-66 for
 * 401(k)/IRA, Rev. Proc. 2026-24 for HSA). Other years are indexed from
 * TAX_DATA_YEAR by the assumed inflation rate, as the IRS indexes them (it also rounds them down
 * to $500 or $100 steps, which this ignores). The HSA catch-up is fixed in
 * law and is not indexed.
 */
export const CONTRIBUTION_LIMITS = {
  /** 401(k) employee deferrals, traditional and Roth combined. */
  elective: 25_500,
  /** Catch-up on deferrals from age 50. */
  catchUp50: 8_500,
  /** SECURE 2.0's higher catch-up at ages 60–63 (replaces the age-50 one). */
  catchUp60to63: 11_750,
  /** Section 415(c): everything going into the plan, you and your employer. */
  annualAdditions: 75_000,
  /** IRA contributions, traditional and Roth combined. */
  ira: 7_500,
  iraCatchUp50: 1_100,
  hsaSelf: 4_500,
  hsaFamily: 9_000,
  hsaCatchUp55: 1_000,
} as const;

export type LimitKind = 'elective' | 'annualAdditions' | 'ira' | 'hsa';

const GROUPS: Record<LimitKind, AccountType[]> = {
  elective: ['traditional_401k', 'roth_401k'],
  annualAdditions: ['traditional_401k', 'roth_401k'],
  ira: ['traditional_ira', 'roth_ira'],
  hsa: ['hsa'],
};

type Owner = 'self' | 'spouse' | 'family';

const DESCRIPTIONS: Record<Owner, Record<LimitKind, string>> = {
  self: {
    elective: 'Your 401(k) contributions',
    annualAdditions: 'Total 401(k) contributions, yours plus your employer’s,',
    ira: 'Your IRA contributions',
    hsa: 'Your HSA contributions',
  },
  spouse: {
    elective: 'Your spouse’s 401(k) contributions',
    annualAdditions: 'Total contributions to your spouse’s 401(k), theirs plus their employer’s,',
    ira: 'Your spouse’s IRA contributions',
    hsa: 'Your spouse’s HSA contributions',
  },
  // Only the HSA family limit is shared between two people.
  family: {
    elective: '',
    annualAdditions: '',
    ira: '',
    hsa: 'Your family’s HSA contributions',
  },
};

function deferralCatchUp(age: number): number {
  if (age >= 60 && age <= 63) return CONTRIBUTION_LIMITS.catchUp60to63;
  if (age >= 50) return CONTRIBUTION_LIMITS.catchUp50;
  return 0;
}

/**
 * The limit of one kind at an age, in today's dollars. Ages are whole years:
 * catch-ups start in the year of the row whose age reaches the threshold.
 */
export function limitAtAge(kind: LimitKind, age: number, hsaCoverage: HsaCoverage = 'self'): number {
  const L = CONTRIBUTION_LIMITS;
  switch (kind) {
    case 'elective':
      return L.elective + deferralCatchUp(age);
    case 'annualAdditions':
      // Catch-up contributions sit on top of the 415(c) limit.
      return L.annualAdditions + deferralCatchUp(age);
    case 'ira':
      return L.ira + (age >= 50 ? L.iraCatchUp50 : 0);
    case 'hsa':
      return hsaCoverage === 'family' ? L.hsaFamily : L.hsaSelf;
  }
}

/** The HSA catch-up, which is not indexed, so it is kept apart. */
function hsaCatchUp(age: number): number {
  return age >= 55 ? CONTRIBUTION_LIMITS.hsaCatchUp55 : 0;
}

export interface ContributionLimitIssue {
  kind: LimitKind;
  accountIds: string[];
  /** First age at which contributions exceed the limit. */
  firstAge: number;
  /** Contributions and limit at that age, in today's dollars. */
  amount: number;
  limit: number;
  message: string;
}

interface LimitGroup {
  owner: Owner;
  accounts: Account[];
  /** How many people's HSA catch-ups the group's limit includes. */
  people: number;
}

/**
 * The sets of accounts that share one limit of a kind. Limits are per
 * person, so your accounts and those marked as a spouse's are checked apart.
 * The exception is an HSA on family coverage: the family limit is one amount
 * for both spouses, so their HSAs are checked together (each still has their
 * own catch-up).
 */
function limitGroups(kind: LimitKind, accounts: Account[]): LimitGroup[] {
  const covered = accounts.filter(account => GROUPS[kind].includes(account.type));
  const mine = covered.filter(account => !account.spouse);
  const spouses = covered.filter(account => account.spouse);
  const sharedFamilyLimit =
    kind === 'hsa' &&
    mine.length > 0 &&
    spouses.length > 0 &&
    covered.some(account => account.hsaCoverage === 'family');
  if (sharedFamilyLimit) return [{ owner: 'family', accounts: covered, people: 2 }];
  const groups: LimitGroup[] = [
    { owner: 'self', accounts: mine, people: 1 },
    { owner: 'spouse', accounts: spouses, people: 1 },
  ];
  return groups.filter(group => group.accounts.length > 0);
}

/**
 * Check every working year of the projection against the IRS limits and
 * report, per limit and per person, the first year contributions exceed it.
 * A limit is shared across a person's accounts of a kind, so each check
 * totals every account it covers. Accounts marked `spouse` are the spouse's;
 * the rest are yours. Catch-up ages use the plan's age for both people.
 */
export function checkContributionLimits(
  planAccounts: Account[],
  accumulation: AccumulationResult,
  inflationRate: number,
  /** Without one, accounts marked `spouse` are always the spouse's. */
  profile?: Pick<Profile, 'filingStatus'>
): ContributionLimitIssue[] {
  // A spouse flag left from when the plan was a couple's is ignored: a
  // single filer's accounts are all checked as one person's.
  const accounts =
    profile && !isCouplePlan(profile, 'US')
      ? planAccounts.map(account => (account.spouse ? { ...account, spouse: undefined } : account))
      : planAccounts;
  const issues: ContributionLimitIssue[] = [];
  const years = accumulation.yearlyBalances;
  if (years.length === 0) return issues;
  const startAge = years[0].age;

  (Object.keys(GROUPS) as LimitKind[]).forEach(kind => {
    limitGroups(kind, accounts).forEach(({ owner, accounts: covered, people }) => {
      const coverage: HsaCoverage = covered.some(a => a.hsaCoverage === 'family') ? 'family' : 'self';

      for (const year of years) {
        // Limits are TAX_DATA_YEAR amounts indexed to the row's calendar
        // year; the message deflates to today's dollars.
        const limitFactor = Math.pow(1 + inflationRate, year.year - TAX_DATA_YEAR);
        const factor = Math.pow(1 + inflationRate, year.age - startAge);
        const nominal = covered.reduce(
          (sum, account) =>
            sum +
            (year.contributions[account.id] || 0) +
            (kind === 'annualAdditions' ? year.employerContributions[account.id] || 0 : 0),
          0
        );
        if (nominal <= 0) continue;
        const nominalLimit =
          limitAtAge(kind, year.age, coverage) * limitFactor +
          (kind === 'hsa' ? hsaCatchUp(year.age) * people : 0);
        // A dollar of slack keeps contributions set exactly at the limit quiet.
        if (nominal > nominalLimit + 1) {
          const amount = nominal / factor;
          const limit = nominalLimit / factor;
          const when = year.age === startAge ? 'this year' : `from age ${year.age}`;
          issues.push({
            kind,
            accountIds: covered.map(a => a.id),
            firstAge: year.age,
            amount,
            limit,
            message: `${DESCRIPTIONS[owner][kind]} (${formatCurrency(amount)}) exceed the ${formatCurrency(limit)} IRS limit ${when}, in today’s dollars.`,
          });
          break;
        }
      }
    });
  });

  return issues;
}

/** A one-line summary of the limits that apply to an account type, for hints. */
export function describeLimits(
  type: AccountType,
  hsaCoverage: HsaCoverage = 'self',
  owner: 'self' | 'spouse' = 'self'
): string | null {
  const L = CONTRIBUTION_LIMITS;
  const fmt = formatCurrency;
  const spouse = owner === 'spouse';
  if (type === 'traditional_401k' || type === 'roth_401k') {
    return spouse
      ? `${TAX_DATA_YEAR} limit: ${fmt(L.elective)} from your spouse (plus ${fmt(L.catchUp50)} from 50, ${fmt(L.catchUp60to63)} at 60–63), shared with any other 401(k) of theirs. Theirs plus their employer’s: ${fmt(L.annualAdditions)}.`
      : `${TAX_DATA_YEAR} limit: ${fmt(L.elective)} of your own (plus ${fmt(L.catchUp50)} from 50, ${fmt(L.catchUp60to63)} at 60–63), shared with any other 401(k). Yours plus your employer’s: ${fmt(L.annualAdditions)}.`;
  }
  if (type === 'traditional_ira' || type === 'roth_ira') {
    return `${TAX_DATA_YEAR} limit: ${fmt(L.ira)} across all ${spouse ? 'their ' : ''}IRAs (plus ${fmt(L.iraCatchUp50)} from 50).`;
  }
  if (type === 'hsa') {
    const base = hsaCoverage === 'family' ? L.hsaFamily : L.hsaSelf;
    const shared = spouse && hsaCoverage === 'family' ? ', shared with any HSA of yours' : '';
    return `${TAX_DATA_YEAR} limit: ${fmt(base)} for ${hsaCoverage === 'family' ? 'family' : 'self-only'} coverage${shared} (plus ${fmt(L.hsaCatchUp55)} from 55).`;
  }
  return null;
}
