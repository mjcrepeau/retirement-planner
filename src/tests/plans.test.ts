/**
 * Named Plans Tests
 *
 * The library of saved plans (switching, saving, reverting, deleting,
 * importing), files holding one plan or several, and the comparison of plans.
 *
 * Run with: npx tsx src/tests/plans.test.ts
 */

import { getCountryConfig, type CountryCode } from '../countries';
import type { Account } from '../types';
import { DEFAULT_ASSUMPTIONS, pinCurrentYear } from '../utils/constants';
import { getCountryDefaultPlan } from '../utils/defaultPlan';
import {
  MAX_SCENARIO_BYTES,
  SCENARIO_SCHEMA_VERSION,
  buildPlansFile,
  buildScenario,
  parsePlanFile,
  parseScenario,
  scenarioFilename,
} from '../utils/export/scenario';
import { accumulationInTodaysDollars, retirementInTodaysDollars } from '../utils/todaysDollars';
import { presentValue } from '../utils/export/realDollars';
import {
  compareInputs,
  compareResults,
  describeChanges,
  evaluatePlan,
  type PlanFigures,
} from '../utils/planCompare';
import { resolvePlanInputs } from '../utils/planInputs';
import { calculateAccumulation } from '../utils/projections';
import {
  MAX_PLAN_NAME,
  addPlan,
  cleanPlanName,
  closeAll,
  deletePlan,
  findByName,
  firstLibrary,
  importConflicts,
  importPlans,
  restorePlan,
  undoImport,
  parseLibrary,
  renamePlan,
  revertPlan,
  samePlan,
  savePlan,
  savePlanAsNew,
  switchPlan,
  uniquePlanName,
  withoutLegacyBenefits,
  type OpenPlans,
  type PlanData,
  type SavedPlan,
} from '../utils/savedPlans';
import { calculateWithdrawals } from '../utils/withdrawals';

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

const bases = { US: getCountryDefaultPlan('US'), CA: getCountryDefaultPlan('CA') };

function data(retirementAge = 65, country: CountryCode = 'US'): PlanData {
  const base = bases[country];
  return { country, ...base, profile: { ...base.profile, retirementAge }, assumptions: DEFAULT_ASSUMPTIONS };
}

const plan = (id: string, name: string, saved = data(), extra: Partial<SavedPlan> = {}): SavedPlan => ({
  id, name, saved, ...extra,
});

function state(plans: SavedPlan[], openId = plans[0].id, working?: PlanData): OpenPlans {
  const open = plans.find(p => p.id === openId)!;
  return { library: { version: 1, openId, plans }, working: working ?? open.saved };
}

const ids = (s: OpenPlans) => s.library.plans.map(p => p.id);
const get = (s: OpenPlans, id: string) => s.library.plans.find(p => p.id === id);
const age = (d: PlanData | undefined) => d?.profile.retirementAge;

function testNames(): void {
  section('Names');
  const plans = [plan('a', 'Retire at 62'), plan('b', 'Retire at 62 (2)')];
  assertEqual(uniquePlanName('New', plans), 'New', 'A free name is kept');
  assertEqual(uniquePlanName('retire AT 62', plans), 'retire AT 62 (3)', 'A taken one gets the next number, whatever its case');
  assertEqual(cleanPlanName('  a \n  b '), 'a b', 'Names are one trimmed line');
  const long = 'x'.repeat(MAX_PLAN_NAME);
  const numbered = uniquePlanName(long, [plan('a', long)]);
  assert(numbered.length <= MAX_PLAN_NAME && numbered.endsWith(' (2)'), 'A numbered name stays within the limit');
}

function testSamePlan(): void {
  section('Telling edits from no edits');
  const a = data();
  const reordered = Object.fromEntries(Object.entries(a.profile).reverse()) as unknown as PlanData['profile'];
  assert(samePlan(a, { ...a, profile: { ...reordered, salary: undefined } }), 'Key order and unset fields don’t count');
  assert(samePlan(a, { ...a, assumptions: { ...a.assumptions, spendingMode: 'withdrawalRate' } }), 'Nor does naming the default spending mode');
  assert(!samePlan(a, data(64)), 'A changed age does');
  assert(!samePlan(a, { ...a, accounts: a.accounts.slice(1) }), 'So does a deleted account');
}

function testSwitching(): void {
  section('Switching keeps each plan’s edits');
  const start = state([plan('a', 'A', data(65)), plan('b', 'B', data(60))], 'a', data(62));
  const onB = switchPlan(start, 'b');
  assertEqual([onB.library.openId, age(onB.working)], ['b', 60], 'The other plan opens with its numbers');
  assertEqual([age(get(onB, 'a')?.saved), age(get(onB, 'a')?.edits)], [65, 62], 'The first keeps its saved version and its edits');
  const back = switchPlan(onB, 'a');
  assertEqual([age(back.working), age(get(back, 'a')?.saved)], [62, 65], 'Coming back finds the edits, still unsaved');
  assert(get(back, 'a')?.edits === undefined, 'The open plan’s edits live only in the working numbers');
  assert(get(switchPlan(state([plan('a', 'A'), plan('b', 'B')]), 'b'), 'a')?.edits === undefined, 'An unchanged plan gains no edits');
  const reloaded = parseLibrary(JSON.stringify(onB.library));
  assertEqual(reloaded, onB.library, 'The library survives storage');
}

function testSaving(): void {
  section('Saving, reverting, duplicating');
  const edited = state([plan('a', 'A', data(65)), plan('b', 'B')], 'a', data(62));
  const saved = savePlan(edited);
  assertEqual([age(get(saved, 'a')?.saved), age(saved.working)], [62, 62], 'Save makes the edits the saved version');
  const reverted = revertPlan(edited);
  assertEqual([age(reverted.working), age(get(reverted, 'a')?.saved)], [65, 65], 'Revert goes back to it');
  const copied = savePlanAsNew(edited, 'C', 'c');
  assertEqual(ids(copied), ['a', 'c', 'b'], 'A new plan sits after the one it came from');
  assertEqual([copied.library.openId, age(copied.working), age(get(copied, 'c')?.saved)], ['c', 62, 62], 'It opens with the edits, saved');
  assert(age(get(copied, 'a')?.saved) === 65 && !get(copied, 'a')?.edits, 'The original goes back to how it was saved');
  assertEqual(get(renamePlan(edited, 'Z'), 'a')?.name, 'Z', 'Renaming renames');
  assertEqual(age(renamePlan(edited, 'Z').working), 62, 'and leaves the edits alone');
}

function testSamples(): void {
  section('Starting numbers nobody saved');
  const fresh: OpenPlans = { library: firstLibrary(data(), true), working: data() };
  assert(fresh.library.plans[0].sample === true, 'A new visitor’s plan is a sample');
  assert(!firstLibrary(data(), false).plans[0].sample, 'Numbers already in the browser are a saved plan');
  assertEqual(ids(addPlan(fresh, plan('ca', 'CA', data(65, 'CA'), { sample: true }), true)), ['ca'], 'Left untouched, a sample goes');
  const touched = { ...fresh, working: data(60) };
  const left = addPlan(touched, plan('b', 'B'), true);
  assertEqual([ids(left), age(get(left, 'first')?.edits)], [['first', 'b'], 60], 'Once changed it is kept');
  assert(get(savePlan(touched, 'Mine'), 'first')?.sample === undefined, 'Saving makes it a plan like any other');
}

function testDeleting(): void {
  section('Deleting');
  const fallback = plan('new', 'My plan', data(), { sample: true });
  const start = state([plan('a', 'A', data(61)), plan('b', 'B', data(62)), plan('c', 'C', data(63))], 'b', data(59));
  const gone = deletePlan(start, 'b', fallback);
  assertEqual([ids(gone), gone.library.openId, age(gone.working)], [['a', 'c'], 'a', 61], 'The plan before it opens');
  const undone = addPlan(gone, closeAll(start)[1], true, 1);
  assertEqual([ids(undone), age(undone.working), age(get(undone, 'b')?.saved)], [['a', 'b', 'c'], 59, 62], 'Undo brings it back in place, edits included');
  const last = deletePlan(state([plan('a', 'A')]), 'a', fallback);
  assertEqual([ids(last), last.library.openId], [['new'], 'new'], 'Deleting the only plan starts a new one');
  assertEqual(ids(addPlan(last, plan('a', 'A'), true, 0)), ['a'], 'and undoing that leaves no leftover');
  // The sample that opened in its place has the freed name; edited before
  // the undo, it stays, so it is numbered.
  const only = state([plan('m', 'My plan', data(61))]);
  const sampleEdited = { ...deletePlan(only, 'm', fallback), working: data(50) };
  const restored = restorePlan(sampleEdited, closeAll(only)[0], 0);
  assertEqual(restored.library.plans.map(p => [p.id, p.name]), [['m', 'My plan'], ['new', 'My plan (2)']],
    'Undo never leaves two plans with one name');
  assertEqual([restored.library.openId, age(restored.working)], ['m', 61], 'and opens the plan it brought back');
  assertEqual(ids(restorePlan(gone, closeAll(start)[1], 1)), ['a', 'b', 'c'], 'With no clash it only puts the plan back');
  const other = deletePlan(state([plan('ca', 'CA', data(65, 'CA')), plan('a', 'A')], 'a'), 'a', fallback);
  assertEqual(other.library.openId, 'new', 'It never lands on the other country’s plan');
}

function testImporting(): void {
  section('Importing');
  let n = 0;
  const newId = () => `i${n++}`;
  const start = state([plan('a', 'Early', data(60)), plan('b', 'Late', data(68))], 'a', data(59));
  const one = importPlans(start, [{ name: 'Other', saved: data(63) }], 'keep', newId);
  assertEqual([one.library.openId, age(one.working)], ['i0', 63], 'A new plan is added and opened');
  assertEqual(age(get(one, 'a')?.edits), 59, 'The plan left behind keeps its edits');

  const incoming = [{ name: 'early', saved: data(55) }];
  assertEqual(importConflicts(start, incoming), ['Early'], 'A name already there is a conflict');
  const kept = importPlans(start, incoming, 'keep', newId);
  assertEqual(kept.library.plans.map(p => p.name), ['Early', 'Late', 'early (2)'], 'Keep both numbers the new one');
  const replaced = importPlans(start, incoming, 'replace', newId);
  assertEqual([ids(replaced), age(replaced.working), age(get(replaced, 'a')?.saved)], [['a', 'b'], 55, 55], 'Replace overwrites it, edits too');

  assertEqual(importConflicts(start, [{ name: 'Early', saved: data(55, 'CA') }]), [], 'The other country’s plan never replaces one');
  const several = importPlans(start, [{ name: 'Late', saved: data(70) }, { name: 'Late', saved: data(71) }], 'replace', newId);
  assertEqual(several.library.plans.map(p => [p.name, age(p.saved)]), [['Early', 60], ['Late', 70], ['Late (2)', 71]], 'Two of one name don’t overwrite each other');
  assertEqual([several.library.openId, age(several.working)], ['a', 59], 'Importing several leaves the open plan open');

  // Undo of a replace: what the import did is taken back, nothing else.
  const editedSince = { ...several, working: data(58) };
  const undone = undoImport(editedSince, start, several);
  assertEqual(undone.library.plans.map(p => [p.name, age(p.saved)]), [['Early', 60], ['Late', 68]],
    'Undo puts the replaced plan back and drops the added one');
  assertEqual([undone.library.openId, age(undone.working)], ['a', 58], 'and keeps a change made since to the open plan');
  const undoneOpen = undoImport(replaced, start, replaced);
  assertEqual([age(undoneOpen.working), age(get(undoneOpen, 'a')?.saved)], [59, 60],
    'Undoing a replace of the open plan brings back its edits');

  // From an untouched sample, replacing the other country's plan must not
  // open it: that reloads the page and the undo with it.
  const caSample = state([plan('us', 'Saved', data(60)), plan('s', 'My plan', data(65, 'CA'), { sample: true })], 's');
  const across = importPlans(caSample, [{ name: 'Saved', saved: data(61) }], 'replace', newId);
  assertEqual([across.library.openId, age(get(across, 'us')?.saved)], ['s', 61],
    'A replace never opens the other country’s plan');
  const acrossUndone = undoImport(across, caSample, across);
  assertEqual([ids(acrossUndone), age(get(acrossUndone, 'us')?.saved)], [['us', 's'], 60], 'so it can be undone');

  const fresh: OpenPlans = { library: firstLibrary(data(), true), working: data() };
  const intoFresh = importPlans(fresh, [{ name: 'My plan', saved: data(50) }, { name: 'B', saved: data(51) }], 'keep', newId);
  assertEqual([intoFresh.library.plans.map(p => p.name), age(intoFresh.working)], [['My plan', 'B'], 50], 'A new visitor’s sample makes way for the file');
}

function testStoredLibrary(): void {
  section('Reading the stored library');
  assertEqual(parseLibrary(null), null, 'None stored');
  assertEqual(parseLibrary('{oops'), null, 'Broken text');
  assertEqual(parseLibrary('{"plans":[{"id":"a"}]}'), null, 'No usable plan');
  const mixed = parseLibrary(JSON.stringify({ openId: 'gone', plans: [{ id: 1 }, plan('a', 'A')] }));
  assertEqual([mixed?.openId, mixed?.plans.length], ['a', 1], 'Bad entries are skipped and a missing open plan falls back');
}

function testLegacy(): void {
  section('Social Security from before income streams');
  const base = data();
  const legacy: PlanData = {
    ...base,
    incomeStreams: [],
    profile: { ...base.profile, socialSecurityBenefit: 24000, socialSecurityStartAge: 68 },
  };
  const migrated = withoutLegacyBenefits(legacy);
  assertEqual(migrated.incomeStreams.map(s => [s.monthlyAmount, s.startAge]), [[2000, 68]], 'It becomes a stream');
  assert(!('socialSecurityBenefit' in migrated.profile), 'and leaves the profile');
  assertEqual(withoutLegacyBenefits({ ...legacy, incomeStreams: base.incomeStreams }).incomeStreams.length, 1, 'An existing stream isn’t doubled');
  const canada = { ...data(65, 'CA'), profile: { ...data(65, 'CA').profile, socialSecurityBenefit: 9000 } };
  assert(withoutLegacyBenefits(canada) === canada, 'Canada’s CPP stays');
}

function testFiles(): void {
  section('Plan files');
  const now = new Date('2026-06-01T12:00:00Z');
  const single = JSON.stringify(buildScenario({ name: 'Retire at 62', ...data(62) }, now));
  const parsed = parsePlanFile(single);
  assert(parsed.ok && parsed.plans.length === 1 && parsed.plans[0].name === 'Retire at 62', 'One plan keeps its name');
  assert(parsed.ok && samePlan(parsed.plans[0].saved, data(62)), 'and its numbers');
  const scenario = parseScenario(single);
  assert(scenario.ok && scenario.scenario.name === 'Retire at 62', 'parseScenario reads the name too');
  assertEqual(scenarioFilename(now, 'Retire at 62!'), 'retirement-plan-retire-at-62-2026-06-01.json', 'The name goes in the file’s');

  const old = parsePlanFile(JSON.stringify({ ...buildScenario(data(), now), schemaVersion: 6 }));
  assert(old.ok && old.plans[0].name === undefined, 'Older files have no name');

  const library = [
    plan('a', 'A', data(65), { edits: data(62) }),
    plan('b', 'B', data(60, 'CA')),
    plan('c', 'C', data(), { sample: true, edits: data(58) }),
  ];
  const file = buildPlansFile(library, now);
  const all = parsePlanFile(JSON.stringify(file));
  assert(all.ok, 'A file of every plan reads back');
  if (all.ok) {
    assertEqual(all.plans.map(p => [p.name, age(p.saved), age(p.edits)]), [['A', 65, 62], ['B', 60, undefined], ['C', 58, undefined]], 'with saved versions and edits');
    assert(samePlan(all.plans[1].saved, data(60, 'CA')), 'and both countries');
  }

  const refused = (value: unknown, text: string, message: string) => {
    const result = parsePlanFile(JSON.stringify(value));
    assert(!result.ok && result.error.includes(text), result.ok ? `${message} (accepted)` : `${message}: ${result.error}`);
  };
  refused({ ...file, plans: [] }, 'no plans', 'An empty list');
  refused({ ...file, plans: 'x' }, 'must be a list', 'Not a list');
  refused({ ...file, plans: [file.plans[0], { ...file.plans[1], country: 'FR' }] }, 'In "B"', 'A bad plan is named');
  refused({ ...file, plans: [{ ...file.plans[0], edits: { country: 'US' } }] }, 'In "A"', 'Bad edits');
  refused({ ...file, schemaVersion: SCENARIO_SCHEMA_VERSION + 1 }, 'newer version', 'A newer format');
  const many = JSON.stringify(buildPlansFile(Array.from({ length: 200 }, (_, i) => plan(`p${i}`, `P${i}`)), now));
  assert(many.length < MAX_SCENARIO_BYTES, '200 plans stay under the size limit');
}

function testFigures(): void {
  section('Figures in today’s dollars');
  const d = data(62);
  const config = getCountryConfig('US');
  const { accounts, assumptions } = resolvePlanInputs(d.accounts, d.profile, d.assumptions, config, 'expected');
  const accumulation = calculateAccumulation(accounts, d.profile, config);
  const retirement = calculateWithdrawals(accounts, d.profile, assumptions, accumulation, config, d.incomeStreams);
  const { figures, balances } = evaluatePlan(d, 'expected');
  const years = 62 - d.profile.currentAge;
  assertEqual(figures?.portfolio, presentValue(accumulation.totalAtRetirement, years, 0.03), 'The portfolio matches the engine’s, deflated');
  assertEqual(balances.map(p => p.age), Array.from({ length: 90 - 35 + 1 }, (_, i) => 35 + i), 'Balances run once for each age to the end');
  assertEqual(balances.find(p => p.age === 62)?.balance, figures?.portfolio, 'and meet the headline figure at retirement');
  assertEqual(
    balances.find(p => p.age === 63)?.balance,
    presentValue(retirement.yearlyWithdrawals[0].totalRemainingBalance, years + 1, 0.03),
    'A year’s closing balance opens the next'
  );
  assertEqual(evaluatePlan({ ...d, accounts: [] }, 'expected').figures, null, 'No accounts, no figures');
  assertEqual(compareResults([figures, null]).map(r => r.values[1]), Array(5).fill('–'), 'and dashes in the table');
}

function testSpendingFigures(): void {
  section('Spending, after tax in today’s dollars');
  const d = data(62);
  const spend = (by: Partial<PlanData['assumptions']>, streams = d.incomeStreams, accounts = d.accounts) =>
    evaluatePlan({ ...d, accounts, incomeStreams: streams, assumptions: { ...d.assumptions, ...by } }, 'expected').figures!;
  const near = (a: number, b: number) => Math.abs(a - b) < 1;
  const large = [{ id: 's', name: 'Pension', monthlyAmount: 50_000, startAge: 50, taxTreatment: 'fully_taxable' as const }];

  const rate = spend({ spendingMode: 'withdrawalRate', safeWithdrawalRate: 0.04 });
  assert(near(rate.beforeTaxSpending, rate.portfolio * 0.04), 'A % of the portfolio is before tax');
  assert(rate.afterTaxSpending < rate.beforeTaxSpending, 'and its tax comes out of the figure shown');

  const amount = spend({ spendingMode: 'amount', annualSpending: 20_000 });
  assert(near(amount.afterTaxSpending, 20_000), 'An amount is shown as entered');
  assert(near(spend({ spendingMode: 'amount', annualSpending: 20_000 }, large).afterTaxSpending, 20_000), 'even with more income than that');
  const broke = d.accounts.map(a => ({ ...a, balance: 0, annualContribution: 0 }));
  assert(near(spend({ spendingMode: 'amount', annualSpending: 20_000 }, [], broke).afterTaxSpending, 0), 'but not when nothing covers it');

  const rich = spend({ spendingMode: 'withdrawalRate' }, large);
  assert(near(rich.beforeTaxSpending, 600_000), 'Income above the budget is all spent');
  assert(rich.afterTaxSpending < rich.beforeTaxSpending, 'after its tax');

  // Switching to an amount starts from the after-tax figure: the same plan, not a dearer one.
  const switched = spend({ spendingMode: 'amount', annualSpending: rate.afterTaxSpending });
  assert(near(switched.afterTaxSpending, rate.afterTaxSpending), 'Switching modes keeps the spending');
  assert(Math.abs(switched.beforeTaxSpending - rate.beforeTaxSpending) < 5, 'and what is drawn for it');
}

function testTodaysDollars(): void {
  section('Results for the charts, in today’s dollars');
  const d = data(62);
  const config = getCountryConfig('US');
  const { accounts, assumptions } = resolvePlanInputs(d.accounts, d.profile, d.assumptions, config, 'expected');
  const accumulation = calculateAccumulation(accounts, d.profile, config);
  const retirement = calculateWithdrawals(accounts, d.profile, assumptions, accumulation, config, d.incomeStreams);
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
  const { figures } = evaluatePlan(d, 'expected');
  const grown = accumulationInTodaysDollars(accumulation, d.profile, assumptions.inflationRate);
  const drawn = retirementInTodaysDollars(retirement, d.profile, assumptions.inflationRate);
  const total = (amounts: Record<string, number>) => Object.values(amounts).reduce((sum, v) => sum + v, 0);

  assert(near(grown.totalAtRetirement, figures!.portfolio), 'The portfolio is the Summary’s');
  assert(near(total(grown.breakdownByGroup), grown.totalAtRetirement), 'and its groups add up to it');
  assertEqual(grown.yearlyBalances[0], accumulation.yearlyBalances[0], 'Today’s row is unchanged');
  assert(near(grown.yearlyBalances[grown.yearlyBalances.length - 1].totalBalance, figures!.portfolio), 'The growth chart ends at it');
  assert(near(drawn.lifetimeTaxesPaid, figures!.taxes), 'Taxes add up to the Summary’s');
  const last = drawn.yearlyWithdrawals[drawn.yearlyWithdrawals.length - 1];
  assert(near(last.totalRemainingBalance, figures!.leftOver), 'The drawdown chart ends at what is left');
  assert(drawn.yearlyWithdrawals.every(y => near(y.grossIncome - y.totalTax, y.afterTaxIncome)), 'Each year still adds up');
  assert(drawn.yearlyWithdrawals.every(y => near(total(y.remainingBalances), y.totalRemainingBalance)), 'and so do its balances');
}

function testChanges(): void {
  section('Changes from the saved version');
  const base: PlanFigures = {
    portfolio: 1_000_000, afterTaxSpending: 60_000, beforeTaxSpending: 70_000,
    depletionAge: null, lifeExpectancy: 90, leftOver: 200_000, taxes: 100_000, penalties: 0,
  };
  const change = (now: Partial<PlanFigures>, before: Partial<PlanFigures> = {}) =>
    describeChanges({ ...base, ...now }, { ...base, ...before });
  assertEqual([...new Set(Object.values(change({})))], ['Same as saved'], 'Nothing moved');
  assertEqual(change({ afterTaxSpending: 64_800 }).monthly, '+$400 from saved', 'More a month');
  assertEqual(change({ taxes: 90_000 }).taxes, '−$10.0k from saved', 'Less tax');
  assertEqual(change({ beforeTaxSpending: 80_000 }).annual, 'Same as saved', 'Spending is compared after tax');
  assertEqual(change({ depletionAge: 85 }, { depletionAge: 88 }).longevity, '3 years less than saved', 'Runs out sooner');
  assertEqual(change({ depletionAge: 89 }, { depletionAge: 88 }).longevity, '1 year longer than saved', 'Runs out later');
  assertEqual(change({ depletionAge: 85 }).longevity, 'Was past 90', 'No longer lasts');
  assertEqual(change({}, { depletionAge: 80 }).longevity, 'Was until 80', 'Now lasts');
  assertEqual(change({ leftOver: 250_000 }).longevity, '$50.0k more left over', 'Lasts either way');
}

function testDifferences(): void {
  section('Which inputs differ');
  const a = data(65);
  const labels = (...plans: PlanData[]) => compareInputs(plans, 'expected').map(r => r.label);
  assertEqual(labels(a, a), [], 'The same plan twice');
  assertEqual(compareInputs([a, data(62), a], 'expected'), [{ label: 'Retirement age', values: ['65', '62', '65'] }], 'Three plans, one difference');

  const [first, second] = a.accounts;
  const change = (account: Account, by: Partial<Account>): Account => ({ ...account, ...by });
  const b = { ...a, accounts: [change(first, { balance: 1, name: 'Old job' }), second] };
  assertEqual(labels(a, b), [`${first.name}: name`, `${first.name}: balance`], 'A renamed account is matched by id');
  assertEqual(
    compareInputs([a, { ...a, accounts: [first] }], 'expected'),
    [{ label: second.name, values: ['$40,000', 'None'] }],
    'An account only one plan has'
  );
  const separate = { ...a, accounts: a.accounts.map((x, i) => change(x, { id: `other-${i}` })) };
  assertEqual(labels(a, separate), [], 'Accounts made separately are matched by name');
  const twins = { ...a, accounts: [change(first, { id: 'x' }), change(first, { id: 'y' })] };
  assertEqual(labels(twins, { ...a, accounts: [change(first, { id: 'z' })] }), [first.name], 'Two accounts of one name are not merged');
  assertEqual(
    compareInputs([a, { ...a, accounts: [first] }, { ...a, accounts: [first, change(second, { returnRate: 0.0625 })] }], 'expected'),
    [
      { label: second.name, values: ['$40,000', 'None', '$40,000'] },
      { label: `${second.name}: return`, values: ['7%', '–', '6.25%'] },
    ],
    'Missing from one, different in the others'
  );

  const amount = { ...a, assumptions: { ...a.assumptions, spendingMode: 'amount' as const, annualSpending: 90000, spendingSteps: [{ fromAge: 60, annualSpending: 1 }, { fromAge: 75, annualSpending: 70000 }] } };
  const spending = compareInputs([a, amount], 'expected');
  assertEqual(spending[0].values, ['4% of portfolio', '$90,000 a year after tax'], 'Spending set two ways');
  assertEqual(spending[1].values, ['None', '$70,000 from 75'], 'Only the changes the engine uses');
  assertEqual(spending.length, 2, 'and nothing about risk, which nobody set');
  const spread = { ...a, assumptions: { ...a.assumptions, conservativeReturnSpread: 0.03 } };
  assertEqual(labels(a, spread), [], 'A return spread is left out while its scenario is off');
  assertEqual(compareInputs([a, spread], 'conservative').map(r => r.values), [['2% lower', '3% lower']], 'and shown while it is on');

  const ca = data(65, 'CA');
  assertEqual(
    compareInputs([ca, { ...ca, profile: { ...ca.profile, region: 'BC' } }], 'expected').map(r => r.label),
    ['Province'],
    'Canada compares provinces'
  );
}

testNames();
testSamePlan();
testSwitching();
testSaving();
testSamples();
testDeleting();
testImporting();
testStoredLibrary();
testLegacy();
testFiles();
testFigures();
testSpendingFigures();
testTodaysDollars();
testChanges();
testDifferences();

assert(findByName('nope', []) === undefined, 'Nothing is found in an empty list');

console.log(`\n${passedTests} passed, ${failedTests} failed`);
if (failedTests > 0) process.exit(1);
