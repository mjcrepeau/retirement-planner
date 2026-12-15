/**
 * Saved-plan handling that needs no browser: the scenario file validator's
 * region fallback, withdrawal ages through a save and load, and number-field
 * parsing edge cases.
 *
 * Run with: npx tsx src/tests/storage.test.ts
 */

import type { Account, Assumptions, IncomeStream, Profile } from '../types';
import type { CountryCode } from '../countries';
import { getCountryConfig } from '../countries';
import { buildScenario, parseScenario, type ScenarioFile } from '../utils/export/scenario';
import {
  birthYearFromAge,
  chosenWithdrawalRules,
  getDefaultWithdrawalAge,
  withWithdrawalAge,
} from '../utils/withdrawalDefaults';
import { parseNumberInput } from '../utils/parseNumber';
import { pinCurrentYear } from '../utils/constants';

pinCurrentYear(2026);

const us = getCountryConfig('US');
const FIXED_DATE = new Date('2026-06-01T12:00:00Z');

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    console.log(`  ✓ ${message}`);
    passed++;
  } else {
    console.error(`  ✗ ${message}`);
    failed++;
  }
}

function section(name: string): void {
  console.log(`\n${'='.repeat(60)}\n${name}\n${'='.repeat(60)}`);
}

const usProfile: Profile = {
  country: 'US',
  currentAge: 45,
  retirementAge: 62,
  lifeExpectancy: 92,
  region: 'NY',
  filingStatus: 'single',
  stateTaxRate: 0.05,
};

const assumptions: Assumptions = { inflationRate: 0.03, safeWithdrawalRate: 0.04, retirementReturnRate: 0.05 };
const streams: IncomeStream[] = [];

function account(overrides: Partial<Account> & Pick<Account, 'id' | 'type'>): Account {
  return {
    name: overrides.id,
    balance: 100000,
    annualContribution: 5000,
    contributionGrowthRate: 0,
    returnRate: 0.06,
    ...overrides,
  };
}

function file(country: CountryCode, profile: unknown, accounts: Account[] = []): ScenarioFile {
  return buildScenario(
    { country, profile: profile as Profile, accounts, incomeStreams: streams, assumptions },
    FIXED_DATE
  );
}

function load(text: string): ScenarioFile | null {
  const result = parseScenario(text);
  if (!result.ok) {
    console.log(`    (rejected: ${result.error})`);
    return null;
  }
  return result.scenario;
}

// ---------------------------------------------------------------------------

function testRegionFallback(): void {
  section('PROFILE WITH NO REGION');
  const usDefault = us.getDefaultProfile().region ?? 'CA'; // the app's default state
  for (const [label, region] of [['null', null], ['empty', ''], ['missing', undefined]] as const) {
    const profile: Record<string, unknown> = { ...usProfile, region };
    if (region === undefined) delete profile.region;
    const loaded = load(JSON.stringify(file('US', profile)));
    assert(loaded !== null, `US file with a ${label} region loads`);
    assert(loaded?.profile.region === usDefault, `…and takes the default state (${usDefault})`);

    const caProfile: Record<string, unknown> = { ...usProfile, country: 'CA', filingStatus: undefined, region };
    if (region === undefined) delete caProfile.region;
    const caLoaded = load(JSON.stringify(file('CA', caProfile)));
    assert(caLoaded?.profile.region === 'ON', `Canadian file with a ${label} region takes Ontario`);
  }
  // A region that is there but not a string, or not a code of the country,
  // is an error rather than silently replaced.
  assert(load(JSON.stringify(file('US', { ...usProfile, region: 12 }))) === null, 'A numeric region is rejected');
  assert(load(JSON.stringify(file('US', { ...usProfile, region: 'XX' }))) === null, 'An unknown state is rejected');
  const kept = load(JSON.stringify(file('US', usProfile)));
  assert(kept?.profile.region === 'NY', 'A valid region is kept as is');
}

function testWithdrawalAgeRoundTrip(): void {
  section('WITHDRAWAL AGES THROUGH SAVE AND LOAD');
  const birthYear = birthYearFromAge(usProfile.currentAge);
  const roth = account({ id: 'roth', type: 'roth_ira' });
  const ira = account({ id: 'ira', type: 'traditional_ira' });
  const rothDefault = getDefaultWithdrawalAge(roth, usProfile.retirementAge, us, birthYear);
  const iraDefault = getDefaultWithdrawalAge(ira, usProfile.retirementAge, us, birthYear);
  assert(rothDefault === 62 && iraDefault === 60, `Defaults: Roth at retirement (62), IRA at 60 (got ${rothDefault}, ${iraDefault})`);

  // The form stores a rule only for an age that differs from the default.
  const stored: Account[] = [
    { ...roth, withdrawalRules: chosenWithdrawalRules(rothDefault, rothDefault) },
    { ...ira, withdrawalRules: chosenWithdrawalRules(65, iraDefault) },
  ];
  assert(stored[0].withdrawalRules === undefined, 'The default age stores no rule');
  assert(stored[1].withdrawalRules?.startAge === 65, 'A chosen age is stored');

  const text = JSON.stringify(file('US', usProfile, stored));
  const raw = JSON.parse(text) as ScenarioFile;
  assert(!('withdrawalRules' in raw.accounts[0]), 'The saved file has no withdrawal age for the default account');
  assert(raw.accounts[1].withdrawalRules?.startAge === 65, 'The saved file keeps the chosen age');

  const loaded = load(text);
  assert(loaded !== null, 'The plan loads');
  if (!loaded) return;
  assert(loaded.accounts[0].withdrawalRules === undefined, 'Loaded: still no withdrawal age for the default account');
  assert(loaded.accounts[1].withdrawalRules?.startAge === 65, 'Loaded: the chosen age is kept');

  // With no stored rule the age keeps following the retirement age.
  const later: Profile = { ...loaded.profile, retirementAge: 66 };
  assert(withWithdrawalAge(loaded.accounts[0], later, us).withdrawalRules?.startAge === 66,
    'After loading, the default follows a new retirement age (66)');
  assert(withWithdrawalAge(loaded.accounts[1], later, us).withdrawalRules?.startAge === 65,
    'A chosen age does not move');

  // A file that writes null for the rules loads as no rule.
  const withNull = JSON.parse(text);
  withNull.accounts[0].withdrawalRules = null;
  assert(load(JSON.stringify(withNull))?.accounts[0].withdrawalRules === undefined, 'withdrawalRules: null loads as none');

  // Saving the loaded plan again gives the same file.
  const again = JSON.stringify(buildScenario(loaded, FIXED_DATE));
  assert(again === JSON.stringify(buildScenario(load(again)!, FIXED_DATE)), 'Save → load → save is stable');
}

function testParseNumberEdgeCases(): void {
  section('NUMBER FIELD PARSING EDGE CASES');
  const cases: [string, number | null, string][] = [
    ['+5', 5, 'A leading plus sign'],
    ['1.', 1, 'A trailing decimal point'],
    ['-.5', -0.5, 'A negative leading decimal'],
    ['−12', -12, 'A typographic minus (U+2212)'],
    ['1_000', 1000, 'Underscore separators'],
    ['1 000', 1000, 'Space separators'],
    ['\t42\n', 42, 'Tabs and newlines'],
    ['$-5', -5, 'A dollar sign before the minus'],
    ['-$5', -5, 'A minus before the dollar sign'],
    ['0', 0, 'Zero'],
    ['1.5B', 1.5e9, 'Upper-case billion suffix'],
    ['0.1k', 100, '"0.1k" is exactly 100'],
    ['1.23456k', 1234.56, '"1.23456k" is exactly 1,234.56 (decimal scaling)'],
    ['0.3m', 300000, '"0.3m" is exactly 300,000'],
    ['5k%', 5000, 'A percent sign anywhere is ignored'],
    ['--5', null, 'A double minus'],
    ['1.2.3', null, 'Two decimal points'],
    ['.', null, 'A lone decimal point'],
    ['-', null, 'A lone minus'],
    ['+', null, 'A lone plus'],
    ['   ', null, 'Only spaces'],
    ['1kk', null, 'A doubled suffix'],
    ['NaN', null, '"NaN"'],
    ['Infinity', null, '"Infinity"'],
    ['0x10', null, 'Hex'],
    ['1/2', null, 'A fraction'],
    ['١٢', null, 'Non-ASCII digits'],
    ['9'.repeat(400), null, 'A number too large for a double'],
  ];
  for (const [text, expected, label] of cases) {
    const got = parseNumberInput(text);
    assert(got === expected, `${label}: ${JSON.stringify(text.length > 12 ? text.slice(0, 12) + '…' : text)} → ${expected} (got ${got})`);
  }
}

testRegionFallback();
testWithdrawalAgeRoundTrip();
testParseNumberEdgeCases();

console.log(`\n${'='.repeat(60)}\nSTORAGE SUMMARY\n${'='.repeat(60)}`);
console.log(`  ✓ Passed: ${passed}`);
console.log(`  ✗ Failed: ${failed}`);
console.log(`  Total: ${passed + failed}\n${'='.repeat(60)}\n`);
if (failed > 0) process.exit(1);
