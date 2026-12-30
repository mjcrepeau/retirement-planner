import {
  getAccountTypeLabel,
  getIncomeTaxTreatmentLabel,
  type Account,
  type AccumulationResult,
  type Assumptions,
  type IncomeStream,
  type Profile,
  type RetirementResult,
  type ReturnScenario,
  type YearlyWithdrawal,
} from '../types';
import { getCountryConfig } from '../countries';
import { OAS_MAX_MONTHLY } from '../countries/canada/constants';
import { DEFAULT_SALARY_GROWTH } from './constants';
import { presentValue } from './export/realDollars';
import { formatCompactCurrency, formatCurrency } from './format';
import { resolvePlanInputs } from './planInputs';
import { calculateAccumulation, effectiveRetirementAge } from './projections';
import { DEFAULT_RETURN_SPREAD } from './returnScenarios';
import { DEFAULT_MARKET_SWINGS, MARKET_SWINGS } from './riskModel';
import type { PlanData } from './savedPlans';
import { activeSpendingSteps, spendsAmount } from './spending';
import { calculateWithdrawals } from './withdrawals';

/**
 * A plan's results in today's dollars. Plans that retire at different ages
 * can't be compared in future dollars: a later year's dollar buys less.
 */
export interface PlanFigures {
  portfolio: number;
  /** What the first year of retirement leaves to spend after tax, however spending is set. */
  afterTaxSpending: number;
  /** The same spending before its tax, without the minimum withdrawals that are reinvested. */
  beforeTaxSpending: number;
  /** The first age short of its spending, or null. */
  depletionAge: number | null;
  lifeExpectancy: number;
  /** Left at the end of the plan. */
  leftOver: number;
  taxes: number;
  penalties: number;
}

/**
 * The first year's spending, nominal. A spending amount is what was entered,
 * unless the year falls short of it. A % of the portfolio is a budget before
 * tax, so what it leaves depends on that year's tax; income streams and
 * benefits larger than the budget are all spent.
 */
function firstYearSpending(first: YearlyWithdrawal, amount: boolean): { afterTax: number; beforeTax: number } {
  const left = first.afterTaxIncome - first.reinvestedAmount;
  if (amount) {
    const afterTax = first.spendingShortfall > 0 ? Math.min(left, first.targetSpending) : first.targetSpending;
    return { afterTax, beforeTax: afterTax + first.totalTax };
  }
  const income = first.grossIncome - first.totalWithdrawal;
  return { afterTax: left, beforeTax: Math.min(first.grossIncome, Math.max(first.targetSpending, income)) };
}

/** Null without a retirement to measure (no accounts, or ages that leave no years). */
export function planFigures(
  profile: Profile,
  assumptions: Assumptions,
  accumulation: AccumulationResult,
  retirement: RetirementResult
): PlanFigures | null {
  const years = retirement.yearlyWithdrawals;
  if (years.length === 0) return null;
  const today = (value: number, age: number) =>
    presentValue(value, age - profile.currentAge, assumptions.inflationRate);
  const retireAge = effectiveRetirementAge(profile);
  const first = years[0];
  const last = years[years.length - 1];
  const spending = firstYearSpending(first, spendsAmount(assumptions));
  return {
    portfolio: today(accumulation.totalAtRetirement, retireAge),
    afterTaxSpending: today(spending.afterTax, first.age),
    beforeTaxSpending: today(spending.beforeTax, first.age),
    depletionAge: retirement.portfolioDepletionAge,
    lifeExpectancy: profile.lifeExpectancy,
    leftOver: today(last.totalRemainingBalance, last.age),
    taxes: years.reduce((sum, y) => sum + today(y.totalTax, y.age), 0),
    penalties: years.reduce((sum, y) => sum + today(y.totalPenalties, y.age), 0),
  };
}

export interface BalancePoint {
  age: number;
  balance: number;
}

export interface PlanOutcome {
  figures: PlanFigures | null;
  /** Total balance at the start of each year of age, in today's dollars. */
  balances: BalancePoint[];
}

/** Runs a plan as the page does for the open one. */
export function evaluatePlan(plan: PlanData, scenario: ReturnScenario): PlanOutcome {
  if (plan.accounts.length === 0) return { figures: null, balances: [] };
  const { profile, incomeStreams } = plan;
  const countryConfig = getCountryConfig(plan.country);
  const { accounts, assumptions } = resolvePlanInputs(
    plan.accounts, profile, plan.assumptions, countryConfig, scenario
  );
  const accumulation = calculateAccumulation(accounts, profile, countryConfig);
  const retirement = calculateWithdrawals(
    accounts, profile, assumptions, accumulation, countryConfig, incomeStreams
  );
  const point = (age: number, balance: number): BalancePoint => ({
    age,
    balance: presentValue(balance, age - profile.currentAge, assumptions.inflationRate),
  });
  return {
    figures: planFigures(profile, assumptions, accumulation, retirement),
    balances: [
      ...accumulation.yearlyBalances.map(row => point(row.age, row.totalBalance)),
      // A retirement row holds the balance at the end of its year, which is
      // the start of the next one.
      ...retirement.yearlyWithdrawals
        .filter(row => row.age < profile.lifeExpectancy)
        .map(row => point(row.age + 1, row.totalRemainingBalance)),
    ],
  };
}

export function formatLasts(figures: PlanFigures): string {
  return figures.depletionAge !== null ? `Until ${figures.depletionAge}` : `Past ${figures.lifeExpectancy}`;
}

/** How the open plan's key figures differ from its saved version, by figure. */
export interface PlanChanges {
  portfolio: string;
  monthly: string;
  annual: string;
  longevity: string;
  taxes: string;
  penalties: string;
}

export const NO_CHANGE = 'Same as saved';

function signedChange(now: number, before: number): string {
  // Compared as shown, so a change too small to see isn't reported.
  const change = Math.round(now) - Math.round(before);
  if (change === 0) return NO_CHANGE;
  return `${change > 0 ? '+' : '−'}${formatCompactCurrency(Math.abs(change))} from saved`;
}

export function describeChanges(now: PlanFigures, before: PlanFigures): PlanChanges {
  let longevity: string;
  if (now.depletionAge !== null && before.depletionAge !== null) {
    const years = now.depletionAge - before.depletionAge;
    longevity =
      years === 0
        ? NO_CHANGE
        : `${Math.abs(years)} ${Math.abs(years) === 1 ? 'year' : 'years'} ${years > 0 ? 'longer' : 'less'} than saved`;
  } else if (now.depletionAge === null && before.depletionAge === null && now.lifeExpectancy === before.lifeExpectancy) {
    const change = Math.round(now.leftOver) - Math.round(before.leftOver);
    longevity =
      change === 0
        ? NO_CHANGE
        : `${formatCompactCurrency(Math.abs(change))} ${change > 0 ? 'more' : 'less'} left over`;
  } else {
    longevity = `Was ${formatLasts(before).toLowerCase()}`;
  }

  return {
    portfolio: signedChange(now.portfolio, before.portfolio),
    monthly: signedChange(now.afterTaxSpending / 12, before.afterTaxSpending / 12),
    annual: signedChange(now.afterTaxSpending, before.afterTaxSpending),
    longevity,
    taxes: signedChange(now.taxes, before.taxes),
    penalties: signedChange(now.penalties, before.penalties),
  };
}

export interface CompareRow {
  label: string;
  /** One per plan, in order. */
  values: string[];
}

const percent = (value: number) => `${Number((value * 100).toFixed(2))}%`;
const yesNo = (value: boolean | undefined) => (value ? 'Yes' : 'No');

/** Cents only when there are any, so two amounts that differ never read the same. */
function money(value: number, country: PlanData['country']): string {
  const currency = country === 'CA' ? 'CAD' : 'USD';
  if (Number.isInteger(value)) return formatCurrency(value, currency);
  return new Intl.NumberFormat(country === 'CA' ? 'en-CA' : 'en-US', { style: 'currency', currency }).format(value);
}

/** A field's label and its value as text; two plans differ in it when the texts do. */
type Fields = [label: string, value: string][];

function profileFields({ profile, country }: PlanData): Fields {
  const fields: Fields = [
    ['Current age', String(profile.currentAge)],
    ['Retirement age', String(profile.retirementAge)],
    ['Life expectancy', String(profile.lifeExpectancy)],
    ['Salary', profile.salary ? money(profile.salary, country) : 'None'],
    ['Yearly raise', profile.salary ? percent(profile.salaryGrowthRate ?? DEFAULT_SALARY_GROWTH) : '–'],
  ];
  if (country === 'US') {
    fields.push(
      ['Filing status', profile.filingStatus === 'married_filing_jointly' ? 'Married filing jointly' : 'Single'],
      ['State tax rate', percent(profile.stateTaxRate ?? 0)]
    );
  } else {
    const region = getCountryConfig(country).getRegions().find(r => r.code === profile.region);
    fields.push(
      ['Province', region?.name ?? profile.region],
      ['Taxed as', profile.incomeSplitting ? 'A couple' : 'One person'],
      ['CPP', profile.socialSecurityBenefit ? `${money(profile.socialSecurityBenefit, country)} a year` : 'None'],
      ['CPP starts', `Age ${profile.socialSecurityStartAge ?? 65}`],
      // Unset means the full pension, as the form shows and the engine pays.
      ['OAS', oasAmount(profile) ? `${money(oasAmount(profile), country)} a year` : 'None'],
      ['OAS starts', `Age ${profile.secondaryBenefitStartAge ?? 65}`]
    );
  }
  return fields;
}

const oasAmount = (profile: PlanData['profile']) => profile.secondaryBenefitAmount ?? OAS_MAX_MONTHLY * 12;

function assumptionFields({ assumptions, profile, country }: PlanData, scenario: ReturnScenario): Fields {
  const amount = spendsAmount(assumptions);
  const steps = amount ? activeSpendingSteps(assumptions, profile.retirementAge) : [];
  const fields: Fields = [
    [
      'Spending',
      amount
        ? `${money(assumptions.annualSpending ?? 0, country)} a year after tax`
        : `${percent(assumptions.safeWithdrawalRate)} of portfolio`,
    ],
    [
      'Spending changes',
      steps.map(step => `${money(step.annualSpending, country)} from ${step.fromAge}`).join(', ') || 'None',
    ],
    ['Inflation', percent(assumptions.inflationRate)],
    ['Return in retirement', percent(assumptions.retirementReturnRate)],
    [
      'Spending tested for risk',
      amount || assumptions.riskSpending === undefined
        ? 'As planned'
        : `${money(assumptions.riskSpending, country)} a year`,
    ],
    ['Market swings', MARKET_SWINGS[assumptions.marketSwings ?? DEFAULT_MARKET_SWINGS].label],
  ];
  // Each spread matters only while its scenario is on.
  if (scenario === 'conservative') {
    fields.push(['Conservative returns', `${percent(assumptions.conservativeReturnSpread ?? DEFAULT_RETURN_SPREAD)} lower`]);
  } else if (scenario === 'optimistic') {
    fields.push(['Optimistic returns', `${percent(assumptions.optimisticReturnSpread ?? DEFAULT_RETURN_SPREAD)} higher`]);
  }
  return fields;
}

function employerText({ employer, employerMatchPercent, employerMatchLimit }: Account, country: PlanData['country']): string {
  if (employer) {
    const parts = [
      ...(employer.flatPercent > 0 ? [`${percent(employer.flatPercent)} of pay`] : []),
      ...employer.matchTiers.map(tier => `${percent(tier.rate)} match to ${percent(tier.upToPercent)} of pay`),
    ];
    if (parts.length === 0) return 'None';
    if (employer.annualMatchCap !== undefined) parts.push(`match capped at ${money(employer.annualMatchCap, country)}`);
    return parts.join(', ');
  }
  if (!employerMatchPercent) return 'None';
  return `${percent(employerMatchPercent)} match${employerMatchLimit === undefined ? '' : ` up to ${money(employerMatchLimit, country)}`}`;
}

function accountFields(account: Account, country: PlanData['country']): Fields {
  const byPay = account.contributionMode === 'salaryPercent';
  return [
    ['name', account.name],
    ['type', getAccountTypeLabel(account.type)],
    ['balance', money(account.balance, country)],
    [
      'contributions',
      byPay ? `${percent(account.contributionPercent ?? 0)} of pay` : `${money(account.annualContribution, country)} a year`,
    ],
    ['contribution growth', byPay ? 'With pay' : percent(account.contributionGrowthRate)],
    ['contributions end', account.contributionEndAge === undefined ? 'At retirement' : `Age ${account.contributionEndAge}`],
    ['employer', employerText(account, country)],
    ['employer money', account.employerContributionsRoth ? 'Roth' : 'Pre-tax'],
    ['return', percent(account.returnRate)],
    ['withdrawals start', account.withdrawalRules ? `Age ${account.withdrawalRules.startAge}` : 'Default age'],
    ['cost basis', account.costBasis === undefined ? 'Full balance' : money(account.costBasis, country)],
    ['HSA coverage', account.hsaCoverage === 'family' ? 'Family' : 'Self'],
    ['salary', account.salary === undefined ? 'From profile' : money(account.salary, country)],
    ['yearly raise', account.salaryGrowthRate === undefined ? 'Default' : percent(account.salaryGrowthRate)],
    ["spouse's", yesNo(account.spouse)],
  ];
}

function streamFields(stream: IncomeStream, country: PlanData['country']): Fields {
  return [
    ['name', stream.name],
    ['amount', `${money(stream.monthlyAmount, country)} a month`],
    ['starts', `Age ${stream.startAge}`],
    ['ends', stream.endAge === undefined ? 'Never' : `After ${stream.endAge}`],
    ['tax', getIncomeTaxTreatmentLabel(stream.taxTreatment)],
    ['rises with inflation', yesNo(stream.inflationAdjusted !== false)],
  ];
}

const differ = (values: string[]) => values.some(value => value !== values[0]);

/** Rows for the fields whose values aren't all the same. Every plan lists the same fields. */
function differingRows(columns: Fields[], label: (field: string) => string = field => field): CompareRow[] {
  // A field one plan doesn't list (it isn't in use there) reads as a dash.
  const names = [...new Set(columns.flatMap(fields => fields.map(([name]) => name)))];
  return names
    .map(name => ({
      label: label(name),
      values: columns.map(fields => fields.find(([field]) => field === name)?.[1] ?? '–'),
    }))
    .filter(row => differ(row.values));
}

/**
 * Lines up the plans' accounts (or streams): by id, which a plan saved from
 * another shares, then by name for plans made separately.
 */
function matchItems<T extends { id: string; name: string }>(lists: T[][]): (T | undefined)[][] {
  const groups: (T | undefined)[][] = [];
  lists.forEach((list, column) => {
    const unmatched = list.filter(item => {
      const group = groups.find(g => g[column] === undefined && g.some(other => other?.id === item.id));
      if (group) group[column] = item;
      return !group;
    });
    for (const item of unmatched) {
      const group = groups.find(g => g[column] === undefined && g.some(other => other?.name === item.name));
      if (group) {
        group[column] = item;
      } else {
        const added: (T | undefined)[] = lists.map(() => undefined);
        added[column] = item;
        groups.push(added);
      }
    }
  });
  return groups;
}

function itemRows<T extends { id: string; name: string }>(
  lists: T[][],
  summary: (item: T, column: number) => string,
  fields: (item: T, column: number) => Fields
): CompareRow[] {
  return matchItems(lists).flatMap(group => {
    const { name } = group.find(item => item !== undefined)!;
    const present = group.flatMap((item, column) => (item ? [fields(item, column)] : []));
    // Missing from a plan: one row says so, with what the others have. When
    // several have it, their own differences follow.
    const rows: CompareRow[] = group.some(item => !item)
      ? [{ label: name, values: group.map((item, column) => (item ? summary(item, column) : 'None')) }]
      : [];
    if (present.length > 1) {
      const columns = group.map((item, column) => (item ? fields(item, column) : null));
      const names = present[0].map(([field]) => field);
      names.forEach((field, i) => {
        const shown = columns.map(column => column?.[i][1]);
        if (differ(shown.filter(value => value !== undefined))) {
          rows.push({ label: `${name}: ${field}`, values: shown.map(value => value ?? '–') });
        }
      });
    }
    return rows;
  });
}

/** One row for each input that isn't the same in every plan. */
export function compareInputs(plans: PlanData[], scenario: ReturnScenario): CompareRow[] {
  const country = (column: number) => plans[column].country;
  return [
    ...differingRows(plans.map(plan => [...profileFields(plan), ...assumptionFields(plan, scenario)])),
    ...itemRows(
      plans.map(plan => plan.accounts),
      (account, column) => money(account.balance, country(column)),
      (account, column) => accountFields(account, country(column))
    ),
    ...itemRows(
      plans.map(plan => plan.incomeStreams),
      (stream, column) => `${money(stream.monthlyAmount, country(column))} a month`,
      (stream, column) => streamFields(stream, country(column))
    ),
  ];
}

/** The results side by side, in today's dollars. */
export function compareResults(figures: (PlanFigures | null)[]): CompareRow[] {
  const row = (label: string, value: (f: PlanFigures) => string): CompareRow => ({
    label,
    values: figures.map(f => (f ? value(f) : '–')),
  });
  return [
    row('Portfolio at retirement', f => formatCompactCurrency(f.portfolio)),
    row('Spending a year, after tax', f => formatCompactCurrency(f.afterTaxSpending)),
    row('Portfolio lasts', formatLasts),
    row('Left at the end', f => formatCompactCurrency(f.leftOver)),
    row('Taxes in retirement', f => formatCompactCurrency(f.taxes)),
    ...(figures.some(f => f && f.penalties >= 0.5)
      ? [row('Early withdrawal penalties', f => formatCompactCurrency(f.penalties))]
      : []),
  ];
}
