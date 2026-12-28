/**
 * Risk Modeling Tests
 *
 * Covers the market histories, the simulations run on them, the spending
 * they test, and the wording of the results.
 *
 * Run with: npx tsx src/tests/risk.test.ts
 */

import type { Assumptions, Profile } from '../types';
import { getCountryConfig, type CountryCode } from '../countries';
import { getCountryDefaultPlan } from '../utils/defaultPlan';
import { DEFAULT_ASSUMPTIONS, pinCurrentYear } from '../utils/constants';
import { resolvePlanInputs } from '../utils/planInputs';
import { calculateAccumulation } from '../utils/projections';
import { calculateWithdrawals } from '../utils/withdrawals';
import { planLasts, withRetirementAge, type PlanInputs } from '../utils/planFixes';
import {
  MARKET_SWINGS,
  depletionAges,
  marketHistories,
  riskSpending,
  planHistories,
  simulateAges,
  simulateLowerReturns,
  simulatePlan,
  toRiskPlan,
  usualReturns,
  type AgeChance,
  type RiskPlan,
  type RiskResult,
} from '../utils/riskModel';
import { chancePhrase, describeRiskAges, describeSensitivity, formatChance } from '../utils/riskText';

pinCurrentYear(2026);

let passedTests = 0;
let failedTests = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    console.log(`  ✓ ${message}`);
    passedTests++;
  } else {
    console.error(`  ✗ ${message}`);
    failedTests++;
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  assert(same, same ? message : `${message} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
}

function section(name: string): void {
  console.log(`\n${name}`);
}

function makePlan(
  assumptions: Partial<Assumptions> = {},
  profile: Partial<Profile> = {},
  country: CountryCode = 'US'
): PlanInputs {
  const base = getCountryDefaultPlan(country);
  return {
    ...base,
    profile: { ...base.profile, ...profile },
    assumptions: { ...DEFAULT_ASSUMPTIONS, ...assumptions },
    country,
    countryConfig: getCountryConfig(country),
    scenario: 'expected',
  };
}
const amount = (annualSpending: number): Partial<Assumptions> => ({ spendingMode: 'amount', annualSpending });

const SIMS = 200;
const simulate = async (plan: RiskPlan) => depletionAges(plan, planHistories(plan).slice(0, SIMS));
async function run(plan: PlanInputs, everyAge = false): Promise<RiskResult> {
  const risk = toRiskPlan(plan)!;
  const planned = await simulatePlan(risk, simulate);
  return everyAge && !planned.ages
    ? { ...planned, ages: await simulateAges(risk, planned.chance, simulate) }
    : planned;
}

section('Market histories');
{
  const histories = marketHistories(0.12);
  const logs = histories.flat().map(Math.log);
  const mean = logs.reduce((sum, x) => sum + x, 0) / logs.length;
  const deviation = Math.sqrt(logs.reduce((sum, x) => sum + (x - mean) ** 2, 0) / logs.length);
  assert(Math.abs(mean) < 0.002, 'The typical (median) growth is the return entered');
  assert(Math.abs(deviation - 0.12) < 0.002, 'Yearly growth varies by the deviation asked for');
  assert(histories.flat().every(x => x > 0 && Number.isFinite(x)), 'No year loses everything');
  assertEqual(marketHistories(0.12, 3), histories.slice(0, 3), 'The same histories every time');
  // Independence: a year says nothing about the next.
  let product = 0;
  let pairs = 0;
  for (const history of histories) {
    for (let i = 1; i < history.length; i++, pairs++) product += Math.log(history[i]) * Math.log(history[i - 1]);
  }
  assert(Math.abs(product / pairs / 0.12 ** 2) < 0.01, 'One year does not predict the next');
}

{
  const { low, high } = usualReturns(0.05, 'medium');
  const returns = marketHistories(MARKET_SWINGS.medium.deviation).flat().map(x => 1.05 * x - 1);
  const inside = returns.filter(r => r > low && r < high).length / returns.length;
  assert(low < 0.05 && high > 0.05 && Math.abs(inside - 0.683) < 0.005, 'About two years in three fall in the range shown');
}

section('Simulations');
{
  // An independent model (150,000 runs, written apart from the engine) of a
  // tax-free account: $1M, $40,000 a year rising 3%, 5% returns, ages 65-94.
  const known = toRiskPlan({
    ...makePlan({ ...amount(40000), retirementReturnRate: 0.05 }, { currentAge: 65, retirementAge: 65, lifeExpectancy: 94 }),
    accounts: [{
      id: 'roth', name: 'Roth', type: 'roth_ira', balance: 1_000_000,
      annualContribution: 0, contributionGrowthRate: 0, returnRate: 0.05,
    }],
    incomeStreams: [],
  })!;
  const chance = (await simulatePlan(known, async p => depletionAges(p, marketHistories(0.12, 10000)))).chance;
  assert(Math.abs(chance - 0.572) < 0.015, `Matches an independent model: 57.2% (got ${(chance * 100).toFixed(1)}%)`);
}
{
  let mismatches = 0;
  const steady = [Array.from({ length: 121 }, () => 1)];
  for (const country of ['US', 'CA'] as const) {
    for (const spending of [30000, 60000, 90000, 140000]) {
      for (const age of [45, 58, 65, 72]) {
        const plan = withRetirementAge(makePlan(amount(spending), {}, country), age);
        const [ranOut] = depletionAges(toRiskPlan(plan)!, steady);
        if ((ranOut === null) !== planLasts(plan)) mismatches++;
      }
    }
  }
  assertEqual(mismatches, 0, 'With steady returns the simulation is the plan itself');

  // A crash has to land in the year it is dated: right before and after retiring.
  const crash = (year: number) => [steady[0].map((x, i) => (i === year ? 0.5 : x))];
  const plan = toRiskPlan(makePlan(amount(70000)))!;
  const [none] = depletionAges(plan, steady);
  const [early] = depletionAges(plan, crash(30));
  const [late] = depletionAges(plan, crash(52));
  const [afterEnd] = depletionAges(plan, crash(56));
  assert(none === null && afterEnd === null, 'The plan lasts, and a crash after it ends changes nothing');
  assert(early !== null && (late === null || late > early), 'A crash on retiring does more harm than a late one');
  assert(depletionAges(plan, crash(0))[0] !== null || depletionAges(plan, crash(29))[0] !== null, 'Crashes before retirement count too');

  const chanceOf = async (plan: PlanInputs) => (await run(plan)).chance;
  const chances = await Promise.all([50000, 70000, 90000].map(spending => chanceOf(makePlan(amount(spending)))));
  assert(chances[0] > chances[1] && chances[1] > chances[2], 'Spending more lowers the chance');
  const swings = await Promise.all((['low', 'medium', 'high'] as const).map(
    marketSwings => chanceOf(makePlan({ ...amount(70000), marketSwings }))
  ));
  assert(swings[0] > swings[1] && swings[1] > swings[2], 'Bigger swings lower the chance of a plan that lasts');
  const lower = await simulateLowerReturns(plan, simulate);
  const entered = makePlan(amount(70000));
  const typed = await chanceOf({
    ...entered,
    accounts: entered.accounts.map(account => ({ ...account, returnRate: account.returnRate - 0.01 })),
    assumptions: { ...entered.assumptions, retirementReturnRate: entered.assumptions.retirementReturnRate - 0.01 },
  });
  assert(lower === typed && lower < (await chanceOf(entered)), 'Returns a point lower match typing them in, and lower the chance');
  const scenarios = await Promise.all((['conservative', 'expected', 'optimistic'] as const).map(
    scenario => chanceOf({ ...makePlan(amount(70000)), scenario })
  ));
  assert(scenarios[0] < scenarios[1] && scenarios[1] < scenarios[2], 'The return scenario shifts the chance');
}

{
  // Stopping a history once the money runs out must not change the answer.
  const plan = withRetirementAge(makePlan(amount(80000)), 62);
  const risk = toRiskPlan(plan)!;
  const { accounts, assumptions } = resolvePlanInputs(risk.accounts, risk.profile, risk.assumptions, plan.countryConfig, 'expected');
  const histories = planHistories(risk).slice(0, SIMS);
  const full = histories.map(history => calculateWithdrawals(
    accounts, risk.profile, assumptions, calculateAccumulation(accounts, risk.profile, plan.countryConfig, history),
    plan.countryConfig, risk.incomeStreams, history
  ).portfolioDepletionAge);
  assert(full.some(age => age !== null), 'Some of these histories run out');
  assertEqual(depletionAges(risk, histories), full, 'Stopping early gives the same ages as running to the end');
  assertEqual(
    [0, 50, 100, 150].flatMap(from => depletionAges(risk, histories.slice(from, from + 50))), full,
    'Split into batches, the histories give the same ages'
  );
}

section('Retirement ages');
{
  const plan = makePlan(amount(70000));
  assertEqual((await run(plan)).ages, null, 'The plan alone leaves the other ages open');
  const { ages, chance, survival } = await run(plan, true);
  assert(ages!.every((a, i) => i === 0 || a.age === ages![i - 1].age + 1), 'Ages run in order without gaps');
  assertEqual(ages!.find(a => a.age === 65)!.chance, chance, 'The planned age has the plan’s chance');
  for (const spending of [40000, 70000, 120000]) {
    const steps: number[] = [];
    const risk = toRiskPlan(makePlan(amount(spending)))!;
    const few = async (tested: RiskPlan) => depletionAges(tested, planHistories(tested).slice(0, 40));
    const { chance: planned } = await simulatePlan(risk, few);
    const tested = (await simulateAges(risk, planned, few, done => steps.push(done))).length - 1;
    assert(
      steps.length === tested + 2 && steps[steps.length - 1] === 1 && steps.every((s, i) => s > 0 && (i === 0 || s >= steps[i - 1])),
      `Progress rises to the end, once per age (spending $${spending}: ${steps.map(s => s.toFixed(2)).join(' ')})`
    );
  }
  const at62 = (await run(withRetirementAge(plan, 62))).chance;
  assertEqual(ages!.find(a => a.age === 62)!.chance, at62, 'Each age matches a plan with that retirement age');
  assert(survival[0].age === 65 && survival[survival.length - 1].age === 90, 'Survival runs from retirement to life expectancy');
  assertEqual(survival[survival.length - 1].chance, chance, 'Survival ends at the plan’s chance');
  assert(survival.every((s, i) => i === 0 || s.chance <= survival[i - 1].chance), 'Survival never rises');

  assertEqual((await run(makePlan(amount(70000), { currentAge: 67 }), true)).ages, [], 'An already-retired plan has no ages to choose');
  const soon = (await run(makePlan(amount(70000), { currentAge: 64 }), true)).ages!;
  assertEqual(soon[0].age, 64, 'No age before today is tested');
  const short = (await run(makePlan(amount(70000), { lifeExpectancy: 67 }), true)).ages!;
  assertEqual(short[short.length - 1].age, 66, 'Every age tested leaves a year of retirement');
}

section('Spending tested');
{
  assertEqual(riskSpending(makePlan(amount(70000))), 70000, 'An amount is used as entered');
  const percent = makePlan();
  const planned = riskSpending(percent);
  assert(planned > 0 && planned % 1000 === 0, 'A % plan starts from what it spends, to the nearest $1,000');
  assertEqual(riskSpending({ ...percent, scenario: 'conservative' }), planned, 'The goal does not follow the return scenario');
  assertEqual(riskSpending(makePlan({ riskSpending: 55000 })), 55000, 'A goal entered replaces it');
  const leftover = toRiskPlan(makePlan({ riskSpending: 55000, spendingSteps: [{ fromAge: 70, annualSpending: 9 }] }))!;
  assertEqual(
    [leftover.assumptions.spendingMode, leftover.assumptions.annualSpending, leftover.assumptions.spendingSteps],
    ['amount', 55000, []],
    'A % plan is tested as an amount, without spending changes left from that mode'
  );
  assertEqual(toRiskPlan({ ...percent, accounts: [] }), null, 'Nothing to test without accounts');
  assertEqual(toRiskPlan(makePlan(amount(0))), null, 'Nothing to test without spending');
  assertEqual(toRiskPlan(makePlan(amount(70000), { lifeExpectancy: 65 })), null, 'Nothing to test without retirement years');
  assert(MARKET_SWINGS.low.deviation < MARKET_SWINGS.high.deviation, 'Presets are in order');
}

section('Wording');
{
  assert(describeSensitivity(0.86, 0.72, 90).startsWith('If returns average 1 point a year less than assumed here, the chance would drop from 85% to 70%.'), 'How far a point less moves the chance');
  assert(describeSensitivity(0.99, 0.98, 90).includes('would still be over 95%.'), 'No drop to report when it rounds to the same');
  assertEqual([1, 0.976, 0.96, 0.849, 0.02, 0].map(formatChance), ['over 95%', 'over 95%', '95%', '85%', 'under 5%', 'under 5%'], 'Chances to the nearest 5%, never certain');
  assertEqual(chancePhrase(0.81), 'about an 80% chance', 'An 80%');
  assertEqual(chancePhrase(0.7), 'about a 70% chance', 'A 70%');
  assertEqual(chancePhrase(0.99), 'over a 95% chance', 'Over 95%');

  const list = (start: number, ...percents: number[]): AgeChance[] =>
    percents.map((p, i) => ({ age: start + i, chance: p / 100 }));
  const profile = { currentAge: 40, retirementAge: 65 };
  const typical = describeRiskAges(list(62, 73, 77, 81, 85, 89, 91, 94), profile);
  assertEqual(
    typical.rows.map(r => `${r.label}: ${r.value}. ${r.note}`),
    ['About a 90% chance: Age 66. 1 year later than planned.', 'About an 85% chance: Age 65. As planned.', 'About an 80% chance: Age 64. 1 year earlier than planned.'],
    'The earliest age for each chance'
  );
  assertEqual(typical.unreached, undefined, 'Nothing to add when every chance is reached');
  assertEqual(
    describeRiskAges(list(50, 96, 97, 98), profile).rows.map(r => r.value),
    ['Age 50 or earlier'],
    'One row when every chance is met at the first age tested'
  );
  assertEqual(
    describeRiskAges(list(40, 96, 97), { currentAge: 40, retirementAge: 41 }).rows[0],
    { label: 'About a 90% chance', value: 'Age 40', note: '1 year earlier than planned, your age today.' },
    'Never earlier than today'
  );
  const partly = describeRiskAges(list(73, 70, 81), profile);
  assertEqual(partly.rows.map(r => r.label), ['About an 80% chance'], 'Only chances reached get a row');
  assertEqual(partly.unreached, 'Retiring as late as 74 gives about an 80% chance, short of 85%.', 'One sentence for the rest');
  assertEqual(describeRiskAges(list(73, 30, 41), profile).rows, [], 'No rows when none is reached');
  // A dip after a chance is first reached: the age must hold from there on.
  assertEqual(describeRiskAges(list(60, 80, 70, 80, 90), profile).rows.map(r => r.value), ['Age 63', 'Age 62'], 'An age counts only if every later one does too');
}

console.log(`\n${passedTests} passed, ${failedTests} failed`);
if (failedTests > 0) process.exit(1);
