/**
 * Display Helper Tests
 *
 * Covers the helpers that decide what the results and forms show: whether
 * the plan is a couple's (and so whether an account's spouse flag counts).
 *
 * Run with: npx tsx src/tests/format.test.ts
 */

import { Account, Profile } from '../types';
import { getCountryConfig } from '../countries';
import { calculateAccumulation } from '../utils/projections';
import { checkContributionLimits } from '../countries/usa/contributionLimits';
import { isCouplePlan, isSpouseAccount } from '../utils/couple';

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
  if (actual === expected) {
    console.log(`  ✓ ${message}`);
    passedTests++;
  } else {
    console.error(`  ✗ ${message} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
    failedTests++;
  }
}

function section(name: string): void {
  console.log(`\n${name}`);
}

function testCouplePlan(): void {
  section('Couple plans and the spouse flag');

  assert(isCouplePlan({ filingStatus: 'married_filing_jointly' }, 'US'), 'US married filing jointly is a couple');
  assert(!isCouplePlan({ filingStatus: 'single' }, 'US'), 'US single is not');
  assert(isCouplePlan({ incomeSplitting: true }, 'CA'), 'Canada taxed as a couple is a couple');
  assert(!isCouplePlan({}, 'CA'), 'Canada taxed as one person is not');
  assert(isSpouseAccount({ spouse: true }, true), 'A marked account is the spouse’s in a couple’s plan');
  assert(!isSpouseAccount({ spouse: true }, false), 'The flag is ignored once the plan is not a couple’s');
  assert(!isSpouseAccount({}, true), 'An unmarked account is yours');

  // Two 401(k)s at $20,000 each: within two people's limits, over one's.
  const usConfig = getCountryConfig('US');
  const profile: Profile = {
    country: 'US',
    region: 'CA',
    currentAge: 45,
    retirementAge: 65,
    lifeExpectancy: 90,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0,
  };
  const account = (id: string, spouse: boolean): Account => ({
    id,
    name: id,
    type: 'traditional_401k',
    balance: 0,
    annualContribution: 20000,
    contributionGrowthRate: 0,
    returnRate: 0,
    ...(spouse ? { spouse: true } : {}),
  });
  const accounts = [account('mine', false), account('theirs', true)];
  const check = (p: Profile) =>
    checkContributionLimits(accounts, calculateAccumulation(accounts, p, usConfig), 0, p);
  assertEqual(check(profile).length, 0, 'Married filing jointly: each 401(k) is checked against its own person’s limit');
  const single = check({ ...profile, filingStatus: 'single' });
  assert(
    single.length === 1 && single[0].kind === 'elective' && single[0].accountIds.length === 2,
    'Single: a leftover spouse flag is ignored, so both 401(k)s share one limit'
  );
  assertEqual(
    checkContributionLimits(accounts, calculateAccumulation(accounts, profile, usConfig), 0).length,
    0,
    'Without a profile the flag is honoured, as before'
  );
}

function runAllTests(): void {
  console.log('\n' + '█'.repeat(60));
  console.log('DISPLAY HELPER TEST SUITE');
  console.log('█'.repeat(60));

  testCouplePlan();

  console.log('\n' + '='.repeat(60));
  console.log('TEST SUMMARY');
  console.log('='.repeat(60));
  console.log(`  ✓ Passed: ${passedTests}`);
  console.log(`  ✗ Failed: ${failedTests}`);
  console.log(`  Total: ${passedTests + failedTests}`);
  console.log('='.repeat(60) + '\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runAllTests();
