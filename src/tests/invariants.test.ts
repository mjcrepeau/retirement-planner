/**
 * Randomized invariant tests of the whole engine.
 *
 * Generates a few hundred plans from a seeded PRNG (so every run sees the
 * same plans), runs them through the same pipeline the app runs (default
 * withdrawal ages, Roth 401(k) employer sub-accounts, a return scenario,
 * accumulation, the retirement phase, and the portfolio needed for some),
 * and checks properties that must hold for ANY plan: accounting identities,
 * no NaN, consecutive rows, non-negative balances and taxes, and so on.
 * Exact dollar figures are tested elsewhere.
 *
 * Run with: npx tsx src/tests/invariants.test.ts
 * Another seed or size: INVARIANT_SEED=123 INVARIANT_PLANS=5000 npx tsx src/tests/invariants.test.ts
 */

import type {
  Account,
  AccountType,
  AccumulationResult,
  Assumptions,
  IncomeStream,
  IncomeTaxTreatment,
  Profile,
  ReturnScenario,
  RetirementResult,
  SpendingStep,
} from '../types';
import { ALL_INCOME_TAX_TREATMENTS, getTaxTreatment } from '../types';
import { getCountryConfig, type CountryConfig } from '../countries';
import { calculateAccumulation, effectiveRetirementAge } from '../utils/projections';
import { calculateRetirementPhase } from '../hooks/useRetirementCalc';
import { calculateWithdrawals } from '../utils/withdrawals';
import { calculateRequiredPortfolio } from '../utils/requiredPortfolio';
import {
  calculatePlanFixes,
  planLasts,
  withAnnualSpending,
  withExtraSavings,
  withRetirementAge,
  withWithdrawalRate,
  type PlanInputs,
} from '../utils/planFixes';
import { describePlanFixes } from '../utils/planFixText';
import { resolvePlanInputs } from '../utils/planInputs';
import { depletionAges, marketHistories, simulateAges, simulatePlan, toRiskPlan, type RiskPlan } from '../utils/riskModel';
import { describeRiskAges } from '../utils/riskText';
import { acceptsEmployerContributions } from '../utils/employerContributions';
import { spendsAmount } from '../utils/spending';
import { SHORTFALL_TOLERANCE, pinCurrentYear } from '../utils/constants';
import { retirementAccounts } from '../utils/reinvestment';

pinCurrentYear(2026);

const SEED = Number(process.env.INVARIANT_SEED ?? 20261214);
const PLAN_COUNT = Number(process.env.INVARIANT_PLANS ?? 400);
// The portfolio-needed search reruns the engine ~30 times; every n-th
// amount-mode plan gets it.
const REQUIRED_PORTFOLIO_EVERY = 1;
// Volatile, so the checks see crashes and booms.
const RISK_HISTORIES = marketHistories(0.18, 3);
let riskChecked = 0;

// ---------------------------------------------------------------------------
// Seeded PRNG (mulberry32)
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(SEED);
const uniform = (lo: number, hi: number) => lo + (hi - lo) * rand();
const int = (lo: number, hi: number) => Math.floor(uniform(lo, hi + 1));
const chance = (p: number) => rand() < p;
function pick<T>(items: readonly T[]): T {
  return items[Math.floor(rand() * items.length)];
}
/** Log-uniform dollars between lo and hi, with a share of exact zeros. */
function dollars(lo: number, hi: number, zeroShare = 0.1): number {
  if (chance(zeroShare)) return 0;
  return Math.round(Math.exp(uniform(Math.log(lo), Math.log(hi))));
}

// ---------------------------------------------------------------------------
// Plan generation
// ---------------------------------------------------------------------------

interface Plan {
  index: number;
  accounts: Account[]; // as stored (before App's derived steps)
  profile: Profile;
  assumptions: Assumptions;
  incomeStreams: IncomeStream[];
  scenario: ReturnScenario;
}

function generateAccount(
  id: string,
  type: AccountType,
  profile: Profile,
  config: CountryConfig
): Account {
  const account: Account = {
    id,
    name: `${config.getAccountTypeLabel(type)} ${id}`,
    type,
    balance: chance(0.15) ? 0 : chance(0.05) ? 5e7 : dollars(100, 5e7, 0),
    annualContribution: dollars(100, 60000, 0.3),
    contributionGrowthRate: chance(0.5) ? 0 : uniform(0, 0.06),
    returnRate: uniform(-0.3, 0.12),
  };
  if (getTaxTreatment(type) === 'taxable' && chance(0.75)) {
    account.costBasis = pick([0, account.balance / 2, account.balance * 1.5]);
  }
  if (chance(0.4)) {
    account.withdrawalRules = { startAge: int(40, 95) };
  }
  if (chance(0.2)) {
    account.contributionEndAge = int(profile.currentAge - 5, profile.retirementAge + 5);
  }
  if (acceptsEmployerContributions(account)) {
    if (chance(0.5)) {
      account.contributionMode = 'salaryPercent';
      account.contributionPercent = uniform(0, 0.2);
    }
    if (chance(0.4)) {
      account.employer = {
        flatPercent: chance(0.5) ? 0 : uniform(0, 0.06),
        matchTiers: chance(0.2)
          ? []
          : [
              { rate: 1, upToPercent: 0.03 },
              ...(chance(0.5) ? [{ rate: uniform(0, 1), upToPercent: 0.03 + uniform(0, 0.05) }] : []),
            ],
        ...(chance(0.3) ? { annualMatchCap: dollars(500, 20000, 0) } : {}),
      };
    }
    if (chance(0.4)) {
      account.employerMatchPercent = uniform(0, 1);
      account.employerMatchLimit = dollars(500, 20000, 0.1);
    }
    if (chance(0.3)) {
      account.salary = dollars(20000, 400000, 0.2);
      if (chance(0.5)) account.salaryGrowthRate = uniform(0, 0.06);
    }
    if (type === 'roth_401k' && chance(0.3)) account.employerContributionsRoth = true;
  }
  if (type === 'hsa') account.hsaCoverage = pick(['self', 'family'] as const);
  if (chance(0.15)) account.spouse = true;
  return account;
}

function generateStream(id: string, profile: Profile): IncomeStream {
  const retire = effectiveRetirementAge(profile);
  const startAge = chance(0.5) ? int(Math.max(18, retire - 15), retire) : int(retire, retire + 20);
  const stream: IncomeStream = {
    id,
    name: `Stream ${id}`,
    monthlyAmount: dollars(50, 15000, 0.05),
    startAge,
    taxTreatment: pick(ALL_INCOME_TAX_TREATMENTS) as IncomeTaxTreatment,
  };
  if (chance(0.3)) stream.endAge = int(startAge - 2, startAge + 25);
  const indexing = rand(); // fixed, explicitly indexed, or unset (indexed)
  if (indexing < 0.3) stream.inflationAdjusted = false;
  else if (indexing < 0.5) stream.inflationAdjusted = true;
  return stream;
}

function generatePlan(index: number): Plan {
  const country = chance(0.5) ? 'US' : 'CA';
  const config = getCountryConfig(country);
  const currentAge = int(25, 80);
  const retirementAge = pick([
    currentAge - int(1, 10), // already retired
    currentAge,
    currentAge + int(1, 30),
  ]);
  const retire = Math.max(currentAge, retirementAge);
  const lifeExpectancy = Math.min(120, retire + int(0, 40));
  const regions = config.getRegions();
  const profile: Profile = {
    country,
    currentAge,
    retirementAge,
    lifeExpectancy,
    region: pick(regions).code,
  };
  if (country === 'US') {
    profile.filingStatus = pick(['single', 'married_filing_jointly'] as const);
    profile.stateTaxRate = chance(0.2) ? 0 : uniform(0, 0.11);
  } else {
    if (chance(0.4)) profile.incomeSplitting = true;
    if (chance(0.8)) {
      profile.socialSecurityBenefit = dollars(1000, 25000, 0.1);
      profile.socialSecurityStartAge = int(55, 75); // out of range is clamped
    }
    if (chance(0.7)) profile.secondaryBenefitStartAge = int(60, 76);
    const oas = rand();
    if (oas < 0.3) profile.secondaryBenefitAmount = 0;
    else if (oas < 0.8) profile.secondaryBenefitAmount = dollars(1000, 12000, 0);
    // else unset: the maximum
  }
  if (chance(0.6)) {
    profile.salary = dollars(15000, 500000, 0.15);
    if (chance(0.5)) profile.salaryGrowthRate = uniform(0, 0.06);
  }

  const types = config.accountTypes.map(t => t.type as AccountType);
  const accountCount = int(0, 6);
  const accounts: Account[] = [];
  for (let i = 0; i < accountCount; i++) {
    // Favour the employer-money cases a little.
    const type = country === 'US' && chance(0.15) ? 'roth_401k' : pick(types);
    accounts.push(generateAccount(`a${i}`, type, profile, config));
  }

  const assumptions: Assumptions = {
    inflationRate: chance(0.1) ? 0 : uniform(0, 0.08),
    safeWithdrawalRate: uniform(0.02, 0.08),
    retirementReturnRate: uniform(-0.3, 0.12),
  };
  if (chance(0.5)) {
    assumptions.spendingMode = 'amount';
    assumptions.annualSpending = dollars(1000, 400000, 0.05);
    if (chance(0.5)) {
      const steps: SpendingStep[] = [];
      const count = int(1, 3);
      for (let i = 0; i < count; i++) {
        // Ages on both sides of retirement (the engine's handling of steps
        // dated at or before retirement is not pinned here).
        steps.push({ fromAge: int(retire - 5, lifeExpectancy + 2), annualSpending: dollars(1000, 400000, 0.05) });
      }
      assumptions.spendingSteps = steps;
    }
  } else if (chance(0.3)) {
    assumptions.spendingMode = 'withdrawalRate';
  }
  if (chance(0.3)) assumptions.conservativeReturnSpread = uniform(0, 0.05);
  if (chance(0.3)) assumptions.optimisticReturnSpread = uniform(0, 0.05);

  const streamCount = int(0, 4);
  const incomeStreams: IncomeStream[] = [];
  for (let i = 0; i < streamCount; i++) incomeStreams.push(generateStream(`s${i}`, profile));

  const scenario = pick(['conservative', 'expected', 'optimistic'] as const);
  return { index, accounts, profile, assumptions, incomeStreams, scenario };
}

// ---------------------------------------------------------------------------
// Running a plan as the app does
// ---------------------------------------------------------------------------

interface Run {
  shownAccounts: Account[];
  shownAssumptions: Assumptions;
  accumulation: AccumulationResult;
  retirement: RetirementResult;
  config: CountryConfig;
  /** Risk modeling: what each year's growth is multiplied by. */
  growthFactors?: readonly number[];
}

function runPlan(plan: Plan): Run {
  const config = getCountryConfig(plan.profile.country);
  const shown = resolvePlanInputs(plan.accounts, plan.profile, plan.assumptions, config, plan.scenario);
  const accumulation = shown.accounts.length === 0
    ? { yearlyBalances: [], finalBalances: {}, totalAtRetirement: 0, breakdownByGroup: {}, finalCostBasis: {} }
    : calculateAccumulation(shown.accounts, plan.profile, config);
  const retirement = calculateRetirementPhase(
    shown.accounts,
    plan.profile,
    shown.assumptions,
    accumulation,
    config,
    plan.incomeStreams
  );
  return { shownAccounts: shown.accounts, shownAssumptions: shown.assumptions, accumulation, retirement, config };
}

/** The retirement phase with the balances at retirement set to `total`, as the portfolio-needed search does. */
function runAtTotal(
  plan: Plan,
  run: Run,
  total: number
): { retirement: RetirementResult; finalBalances: Record<string, number> } {
  const acc = run.accumulation;
  let finalBalances: Record<string, number>;
  let finalCostBasis: Record<string, number>;
  if (acc.totalAtRetirement > 0) {
    const scale = total / acc.totalAtRetirement;
    finalBalances = Object.fromEntries(Object.entries(acc.finalBalances).map(([k, v]) => [k, v * scale]));
    finalCostBasis = Object.fromEntries(Object.entries(acc.finalCostBasis ?? {}).map(([k, v]) => [k, v * scale]));
  } else {
    const share = total / run.shownAccounts.length;
    finalBalances = Object.fromEntries(run.shownAccounts.map(a => [a.id, share]));
    finalCostBasis = { ...finalBalances };
  }
  const retirement = calculateWithdrawals(
    run.shownAccounts,
    plan.profile,
    run.shownAssumptions,
    { ...acc, finalBalances, finalCostBasis, totalAtRetirement: total },
    run.config,
    plan.incomeStreams
  );
  return { retirement, finalBalances };
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

let passedPlans = 0;
let failedPlans = 0;
let checks = 0;
let requiredPortfolioChecked = 0;
let reinvestedRows = 0;
let fixesChecked = 0;

/** Every failure message for the plan being checked. */
let failures: string[] = [];

function check(condition: boolean, message: () => string): void {
  checks++;
  if (!condition) failures.push(message());
}

/** Equal within a cent, or a relative 1e-9 for large figures. */
function close(a: number, b: number, abs = 0.01): boolean {
  return Math.abs(a - b) <= Math.max(abs, 1e-9 * Math.max(Math.abs(a), Math.abs(b)));
}

function sum(values: Iterable<number>): number {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

/** Paths of every non-finite number inside a value. */
function nonFinitePaths(value: unknown, path: string, out: string[]): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) out.push(`${path}=${value}`);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => nonFinitePaths(v, `${path}[${i}]`, out));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) nonFinitePaths(v, `${path}.${k}`, out);
  }
}

function checkAccumulation(plan: Plan, run: Run): void {
  const { profile } = plan;
  const { accumulation: acc, shownAccounts } = run;
  if (shownAccounts.length === 0) return;
  const rows = acc.yearlyBalances;
  const years = Math.max(0, profile.retirementAge - profile.currentAge);

  check(rows.length === years + 1, () => `accumulation has ${rows.length} rows, expected ${years + 1}`);
  rows.forEach((row, i) => {
    check(row.age === profile.currentAge + i, () => `accumulation row ${i} age ${row.age}`);
    check(row.year === 2026 + i, () => `accumulation row ${i} year ${row.year}`);
    check(close(row.totalBalance, sum(Object.values(row.balances))),
      () => `accumulation row ${i} totalBalance ${row.totalBalance} ≠ Σ balances`);
    for (const account of shownAccounts) {
      const id = account.id;
      check(row.balances[id] >= 0, () => `accumulation row ${i} ${id} balance ${row.balances[id]} < 0`);
      check(row.contributions[id] >= 0 && row.employerContributions[id] >= 0,
        () => `accumulation row ${i} ${id} negative contribution`);
      if (account.employerFundsFor) {
        // A Roth 401(k)'s pre-tax employer money lands here, never in the Roth balance.
        check(row.employerContributions[account.employerFundsFor] === 0,
          () => `accumulation row ${i}: employer money left in Roth ${account.employerFundsFor}`);
      }
      const next = rows[i + 1];
      if (next) {
        const expected = row.balances[id] * (1 + account.returnRate) * (run.growthFactors?.[i] ?? 1) +
          row.contributions[id] + row.employerContributions[id];
        check(close(next.balances[id], expected),
          () => `accumulation ${id} age ${next.age}: ${next.balances[id]} ≠ ${expected}`);
      } else {
        check(row.contributions[id] === 0 && row.employerContributions[id] === 0,
          () => `retirement-age row records contributions for ${id}`);
        check(close(row.balances[id], acc.finalBalances[id]),
          () => `retirement-age row ${id} ${row.balances[id]} ≠ final ${acc.finalBalances[id]}`);
      }
    }
  });
  check(close(acc.totalAtRetirement, sum(Object.values(acc.finalBalances))),
    () => `totalAtRetirement ${acc.totalAtRetirement} ≠ Σ final balances`);
}

function checkRetirement(
  plan: Plan,
  run: Run,
  retirement: RetirementResult,
  label: string,
  startBalances: Record<string, number> = run.accumulation.finalBalances
): void {
  const { profile, incomeStreams } = plan;
  const { shownAccounts, shownAssumptions } = run;
  const rows = retirement.yearlyWithdrawals;
  if (shownAccounts.length === 0) {
    check(rows.length === 0, () => `${label}: rows without accounts`);
    return;
  }
  const start = effectiveRetirementAge(profile);
  // The page's own result is empty without years of retirement
  // (calculateRetirementPhase); the engine called directly runs the one year.
  if (label === 'retirement' && profile.lifeExpectancy <= start) {
    check(rows.length === 0, () => `${label}: rows without years of retirement`);
    return;
  }
  const expectedRows = profile.lifeExpectancy - start + 1;
  const growthAt = (age: number) =>
    (1 + shownAssumptions.retirementReturnRate) * (run.growthFactors?.[age - profile.currentAge] ?? 1);

  check(rows.length === expectedRows, () => `${label}: ${rows.length} rows, expected ${expectedRows}`);
  check(rows[0]?.age === start, () => `${label}: first row age ${rows[0]?.age}, expected ${start}`);

  // Minimum withdrawals beyond spending go into the plan's first taxable
  // account, or the one the engine opened.
  const accounts = retirementAccounts(shownAccounts, retirement);
  const depositId = accounts.find(a => getTaxTreatment(a.type) === 'taxable')?.id;
  check(!retirement.reinvestmentAccount || rows.some(r => r.reinvestedAmount > 0),
    () => `${label}: account opened with nothing reinvested`);

  let previous: Record<string, number> = { ...startBalances };
  let firstShortfallAge: number | null = null;
  rows.forEach((row, i) => {
    const at = `${label} age ${row.age}`;
    check(row.age === start + i, () => `${at}: ages not consecutive`);
    check(row.year === 2026 + (start - profile.currentAge) + i, () => `${at}: year ${row.year}`);

    check(row.reinvestedAmount >= 0 && row.reinvestedAmount <= row.rmdAmount + 0.01,
      () => `${at}: reinvested ${row.reinvestedAmount} of minimum ${row.rmdAmount}`);
    if (row.reinvestedAmount > 0) {
      reinvestedRows++;
      check(row.spendingShortfall === 0, () => `${at}: reinvested in a year short of spending`);
      check(depositId !== undefined, () => `${at}: reinvested with no taxable account`);
    }

    for (const account of accounts) {
      const id = account.id;
      const before = previous[id] ?? 0;
      const deposit = id === depositId ? row.reinvestedAmount : 0;
      const w = row.withdrawals[id] ?? 0;
      const after = row.remainingBalances[id] ?? 0;
      check(w >= 0, () => `${at}: ${id} withdrawal ${w} < 0`);
      check(w <= before + 1e-6 * Math.max(1, before), () => `${at}: ${id} withdrew ${w} from ${before}`);
      check(after >= 0, () => `${at}: ${id} balance ${after} < 0`);
      check(close(after, (before - w + deposit) * growthAt(row.age)),
        () => `${at}: ${id} end ${after} ≠ (${before} − ${w} + ${deposit}) × ${growthAt(row.age)}`);
    }
    previous = row.remainingBalances;

    check(close(row.totalWithdrawal, sum(Object.values(row.withdrawals))),
      () => `${at}: total withdrawal ${row.totalWithdrawal} ≠ Σ by account`);
    check(close(row.totalRemainingBalance, sum(Object.values(row.remainingBalances))),
      () => `${at}: total remaining ≠ Σ by account`);
    check(close(row.incomeStreamIncome, sum(Object.values(row.incomeByStream))),
      () => `${at}: stream income ${row.incomeStreamIncome} ≠ Σ by stream`);
    for (const id of Object.keys(row.incomeByStream)) {
      check(incomeStreams.some(s => s.id === id), () => `${at}: unknown stream ${id}`);
    }
    check(close(row.grossIncome, row.totalWithdrawal + row.governmentBenefitIncome + row.incomeStreamIncome),
      () => `${at}: gross ${row.grossIncome} ≠ withdrawals + benefits + streams`);
    check(close(row.totalPenalties, sum(row.earlyWithdrawalPenalties.map(p => p.amount))),
      () => `${at}: total penalties ≠ Σ penalties`);
    check(close(row.totalTax, row.federalTax + row.stateTax + row.totalPenalties),
      () => `${at}: total tax ${row.totalTax} ≠ federal + regional + penalties`);
    check(close(row.afterTaxIncome, row.grossIncome - row.totalTax),
      () => `${at}: after-tax ≠ gross − tax`);
    check(row.federalTax >= 0 && row.stateTax >= 0 && row.totalPenalties >= 0,
      () => `${at}: negative tax (${row.federalTax}, ${row.stateTax}, ${row.totalPenalties})`);
    check(row.governmentBenefitIncome >= 0, () => `${at}: negative benefits`);
    if (plan.profile.country === 'CA') {
      check(row.totalPenalties === 0, () => `${at}: Canadian penalty`);
    }

    check(row.spendingShortfall === 0 || row.spendingShortfall > SHORTFALL_TOLERANCE,
      () => `${at}: shortfall ${row.spendingShortfall} within tolerance but reported`);
    if (row.spendingShortfall > 0) {
      if (firstShortfallAge === null) firstShortfallAge = row.age;
      check(Object.values(row.remainingBalances).every(b => b === 0),
        () => `${at}: shortfall ${row.spendingShortfall} with money left ${JSON.stringify(row.remainingBalances)}`);
    }
    if (spendsAmount(shownAssumptions) && row.spendingShortfall === 0) {
      // Within the $1 shortfall tolerance plus the gross-up's 50¢ convergence.
      check(row.afterTaxIncome - row.reinvestedAmount >= row.targetSpending - SHORTFALL_TOLERANCE - 0.5,
        () => `${at}: after-tax ${row.afterTaxIncome} below target ${row.targetSpending} with no shortfall`);
    }
  });

  check(retirement.portfolioDepletionAge === firstShortfallAge,
    () => `${label}: depletion age ${retirement.portfolioDepletionAge}, first shortfall at ${firstShortfallAge}`);
  check(close(retirement.lifetimeTaxesPaid, sum(rows.map(r => r.totalTax)), 0.05),
    () => `${label}: lifetime taxes ${retirement.lifetimeTaxesPaid} ≠ Σ total tax`);
}

function checkRequiredPortfolio(plan: Plan, run: Run): void {
  const required = calculateRequiredPortfolio(
    run.shownAccounts,
    plan.profile,
    run.shownAssumptions,
    run.accumulation,
    run.config,
    plan.incomeStreams
  );
  if (run.shownAccounts.length === 0) {
    check(required === null, () => `portfolio needed ${required} without accounts`);
    return;
  }
  if (required === null) return;
  requiredPortfolioChecked++;
  check(Number.isFinite(required) && required >= 0, () => `portfolio needed ${required}`);
  const at = runAtTotal(plan, run, required);
  check(at.retirement.portfolioDepletionAge === null,
    () => `portfolio needed ${required} still runs out at ${at.retirement.portfolioDepletionAge}`);
  checkRetirement(plan, run, at.retirement, 'at portfolio needed', at.finalBalances);
  // The search's precision is relative to the answer (0.05%, or $1), so 98%
  // of it runs out however small it is next to the projection.
  if (required > 0) {
    const below = runAtTotal(plan, run, required * 0.98).retirement;
    check(below.portfolioDepletionAge !== null,
      () => `98% of portfolio needed (${required * 0.98}) does not run out`);
  }
}

/**
 * Every answer to "what would make it last" works when entered in the plan,
 * and one step past it doesn't.
 */
function checkPlanFixes(plan: Plan, run: Run): void {
  const { profile, assumptions } = plan;
  const inputs: PlanInputs = { ...plan, country: profile.country, countryConfig: run.config };
  const fixes = calculatePlanFixes(inputs);
  if (!fixes) {
    check(plan.accounts.length === 0 || profile.lifeExpectancy <= effectiveRetirementAge(profile),
      () => 'no plan fixes for a plan that can be solved');
    return;
  }
  fixesChecked++;
  check(fixes.lasts === (run.retirement.portfolioDepletionAge === null),
    () => `fixes say lasts=${fixes.lasts}, the results run out at ${run.retirement.portfolioDepletionAge}`);
  const works = (label: string, changed: PlanInputs) => check(planLasts(changed), () => `${label} does not last`);
  const fails = (label: string, changed: PlanInputs) => check(!planLasts(changed), () => `${label} lasts, past the limit`);

  const age = fixes.retirementAge?.value;
  if (age != null) {
    works(`retiring at ${age}`, withRetirementAge(inputs, age));
    check(fixes.lasts ? age <= profile.retirementAge : age > profile.retirementAge,
      () => `retirement age ${age} is on the wrong side of ${profile.retirementAge}`);
    if (!fixes.lasts || age > profile.currentAge) fails(`retiring at ${age - 1}`, withRetirementAge(inputs, age - 1));
  }
  const savings = fixes.extraMonthlySavings?.value;
  if (savings != null) {
    works(`saving ${savings} more`, withExtraSavings(inputs, savings));
    fails(`saving ${savings - 10} more`, withExtraSavings(inputs, savings - 10));
  }
  const spending = fixes.annualSpending?.value;
  if (spending != null) {
    works(`spending ${spending}`, withAnnualSpending(inputs, spending));
    fails(`spending ${spending + 100}`, withAnnualSpending(inputs, Math.floor(spending / 100) * 100 + 100));
    check(fixes.lasts ? spending >= (assumptions.annualSpending ?? 0) : spending < (assumptions.annualSpending ?? 0),
      () => `spending ${spending} is on the wrong side of ${assumptions.annualSpending}`);
  }
  const rate = fixes.withdrawalRate?.value;
  if (rate != null) {
    works(`a ${rate} withdrawal rate`, withWithdrawalRate(inputs, rate));
    if (rate < 0.1) {
      const next = (Math.floor(rate * 1000 + 1e-6) + 1) / 1000;
      fails(`a ${next} withdrawal rate`, withWithdrawalRate(inputs, next));
    }
  }

  // The words: every row is a real change, and there is always something to read.
  const text = describePlanFixes(fixes, profile, run.shownAssumptions, profile.country);
  const words = [
    text.title, text.empty ?? '', text.warning ?? '', text.caption ?? '',
    text.nextStep?.reason ?? '', text.nextStep?.question ?? '', text.nextStep?.label ?? '',
    ...text.rows.flatMap(row => [row.label, row.value, row.lead, row.note]),
  ].join(' ');
  check((text.rows.length > 0) !== Boolean(text.empty), () => 'plan fixes show neither or both of rows and a sentence');
  check(!/NaN|undefined|null|Infinity|\(0%\)|\$0 (a |more|less|\()|\b0 years/.test(words), () => `odd plan fixes text: ${words}`);
  if (age === profile.retirementAge) {
    check(!text.rows.some(row => row.label.startsWith('Retire')), () => 'a row for the retirement age already planned');
  }
  if (profile.currentAge >= profile.retirementAge) {
    check(!/retir(e|ing) (early|earlier|later)|you could retire|Save more/.test(words), () => `retirement advice for a retired plan: ${words}`);
  }
}

/**
 * The plan with returns that vary from year to year must still add up, and
 * the risk simulations must agree with it and with the results.
 */
async function checkRisk(plan: Plan, run: Run): Promise<void> {
  const inputs: PlanInputs = { ...plan, country: plan.profile.country, countryConfig: run.config };
  const risk = toRiskPlan(inputs);
  if (!risk) return;
  riskChecked++;
  const tested: Plan = { ...plan, assumptions: risk.assumptions };
  const { shownAccounts, shownAssumptions } = runPlan(tested);
  for (const growthFactors of RISK_HISTORIES) {
    const accumulation = calculateAccumulation(shownAccounts, plan.profile, run.config, growthFactors);
    const retirement = calculateWithdrawals(
      shownAccounts, plan.profile, shownAssumptions, accumulation, run.config, plan.incomeStreams, growthFactors
    );
    const bad: string[] = [];
    nonFinitePaths(accumulation, 'varied accumulation', bad);
    nonFinitePaths(retirement, 'varied retirement', bad);
    check(bad.length === 0, () => `non-finite numbers: ${bad.slice(0, 5).join(', ')}`);
    const varied: Run = { ...run, shownAccounts, shownAssumptions, accumulation, retirement, growthFactors };
    checkAccumulation(tested, varied);
    checkRetirement(tested, varied, retirement, 'varied retirement');
    const [ranOut] = depletionAges(risk, [growthFactors]);
    check(ranOut === retirement.portfolioDepletionAge, () => `simulated to ${ranOut}, runs to ${retirement.portfolioDepletionAge}`);
  }

  const { profile } = plan;
  const simulate = async (tested: RiskPlan) => depletionAges(tested, RISK_HISTORIES);
  const { chance, survival, ages: retiredAges } = await simulatePlan(risk, simulate);
  const ages = retiredAges ?? (await simulateAges(risk, chance, simulate));
  check([chance, ...survival.map(s => s.chance), ...ages.map(a => a.chance)].every(c => c >= 0 && c <= 1),
    () => 'a chance is outside 0 to 1');
  if (ages.length === 0) return;
  check(ages.every((a, i) => a.age === ages[0].age + i && a.age >= profile.currentAge && a.age < profile.lifeExpectancy),
    () => `ages tested: ${ages.map(a => a.age).join(', ')}`);
  const { rows, unreached } = describeRiskAges(ages, profile);
  check(rows.length > 0 || !!unreached, () => 'the retirement ages say nothing');
  check(!/NaN|undefined|null|Infinity/.test(JSON.stringify({ rows, unreached: unreached ?? '' })), () => 'odd risk wording');
}

async function checkPlan(plan: Plan): Promise<void> {
  failures = [];
  let run: Run | null = null;
  try {
    run = runPlan(plan);
    const bad: string[] = [];
    nonFinitePaths(run.accumulation, 'accumulation', bad);
    nonFinitePaths(run.retirement, 'retirement', bad);
    check(bad.length === 0, () => `non-finite numbers: ${bad.slice(0, 5).join(', ')}`);
    checkAccumulation(plan, run);
    checkRetirement(plan, run, run.retirement, 'retirement');

    const again = runPlan(plan);
    check(JSON.stringify(again.accumulation) === JSON.stringify(run.accumulation) &&
      JSON.stringify(again.retirement) === JSON.stringify(run.retirement),
      () => 'same plan twice gave different results');

    if (spendsAmount(plan.assumptions) && plan.index % REQUIRED_PORTFOLIO_EVERY === 0) {
      checkRequiredPortfolio(plan, run);
    }
    checkPlanFixes(plan, run);
    await checkRisk(plan, run);
  } catch (error) {
    failures.push(`threw: ${error instanceof Error ? error.stack : String(error)}`);
  }

  if (failures.length === 0) {
    passedPlans++;
    return;
  }
  failedPlans++;
  console.error(`\n✗ Plan ${plan.index} (seed ${SEED}) failed ${failures.length} check(s):`);
  failures.slice(0, 8).forEach(f => console.error(`    ${f}`));
  if (failures.length > 8) console.error(`    … and ${failures.length - 8} more`);
  console.error(`  Plan: ${JSON.stringify({
    accounts: plan.accounts,
    profile: plan.profile,
    assumptions: plan.assumptions,
    incomeStreams: plan.incomeStreams,
    scenario: plan.scenario,
  })}`);
}

// ---------------------------------------------------------------------------

const started = Date.now();
console.log(`Randomized engine invariants: ${PLAN_COUNT} plans, seed ${SEED}`);
for (let i = 0; i < PLAN_COUNT; i++) await checkPlan(generatePlan(i));
const seconds = ((Date.now() - started) / 1000).toFixed(1);

console.log('\n' + '='.repeat(60));
console.log('INVARIANTS SUMMARY');
console.log('='.repeat(60));
console.log(`  ✓ Plans passed: ${passedPlans}`);
console.log(`  ✗ Plans failed: ${failedPlans}`);
console.log(`  Checks: ${checks} (portfolio needed checked on ${requiredPortfolioChecked} plans; plan fixes on ${fixesChecked}; risk on ${riskChecked}; ${reinvestedRows} rows with reinvested minimums), ${seconds}s, seed ${SEED}`);
console.log('='.repeat(60) + '\n');

if (failedPlans > 0) process.exit(1);
