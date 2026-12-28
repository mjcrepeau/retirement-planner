/**
 * Display Helper Tests
 *
 * Covers the helpers that decide what the results and forms show: compact
 * currency for key figures and chart axes, the round axis scale, and whether
 * the plan is a couple's (and so whether an account's spouse flag counts).
 *
 * Run with: npx tsx src/tests/format.test.ts
 */

import { Account, Profile } from '../types';
import { getCountryConfig } from '../countries';
import { calculateAccumulation } from '../utils/projections';
import { checkContributionLimits } from '../countries/usa/contributionLimits';
import { isCouplePlan, isSpouseAccount } from '../utils/couple';
import { formatAxisCurrency, formatCompactCurrency, localDateStamp, niceTicks } from '../utils/format';
import { formatCell } from '../utils/export/format';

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

function testCompactCurrency(): void {
  section('Compact currency (key figures)');

  assertEqual(formatCompactCurrency(0), '$0', 'Zero');
  assertEqual(formatCompactCurrency(-0.4), '$0', 'A tiny negative that rounds away has no sign');
  assertEqual(formatCompactCurrency(999.4), '$999', 'Whole dollars below $1,000');
  assertEqual(formatCompactCurrency(999.5), '$1.0k', '$999.50 rounds up into thousands');
  assertEqual(formatCompactCurrency(14451), '$14.5k', 'Thousands keep one decimal');
  assertEqual(formatCompactCurrency(999949), '$999.9k', 'Just under the rounding point stays in thousands');
  assertEqual(formatCompactCurrency(999950), '$1.00M', '999,950 rounds up into millions');
  assertEqual(formatCompactCurrency(1435043), '$1.44M', 'Millions keep two decimals');
  assertEqual(formatCompactCurrency(999995000), '$1.00B', 'Rounds up into billions');
  assertEqual(formatCompactCurrency(2.5e9), '$2.50B', 'Billions keep two decimals');
  assertEqual(formatCompactCurrency(999995e6), '$1.00T', 'Rounds up into trillions');
  assertEqual(formatCompactCurrency(791254.38e9), '$791.25T', 'Trillions keep two decimals (not "$791254.38B")');
  assertEqual(formatCompactCurrency(1e15), '$1,000T', 'Past the trillions, the trillions are grouped');
  assertEqual(formatCompactCurrency(-2500), '-$2.5k', 'Negatives keep their sign');
  assertEqual(formatCompactCurrency(-999950), '-$1.00M', 'Negatives switch units the same way');
  assertEqual(formatCompactCurrency(NaN), '–', 'Not a number reads as an en dash');
  // The print report's table cells follow the same convention.
  assertEqual(formatCell(null, 'currency', 'USD'), '–', 'An empty report cell reads as an en dash');
  assertEqual(formatCell(Infinity, 'number', 'USD'), '–', 'A non-finite report cell reads as an en dash');
}

function testAxisCurrency(): void {
  section('Axis currency (chart ticks)');

  assertEqual(formatAxisCurrency(0), '$0', 'Zero');
  assertEqual(formatAxisCurrency(750), '$750', 'Whole dollars below $1,000');
  assertEqual(formatAxisCurrency(999.5), '$1k', '$999.50 rounds up into thousands');
  assertEqual(formatAxisCurrency(150000), '$150k', 'Round thousands have no decimal');
  assertEqual(formatAxisCurrency(2500), '$2.5k', 'A half step keeps its decimal');
  assertEqual(formatAxisCurrency(999950), '$1M', '999,950 reads $1M, not $1000k');
  assertEqual(formatAxisCurrency(2e6), '$2M', 'Millions');
  assertEqual(formatAxisCurrency(2.5e6), '$2.5M', 'A half million keeps its decimal');
  assertEqual(formatAxisCurrency(3e9), '$3B', 'Billions');
  assertEqual(formatAxisCurrency(4e12), '$4T', 'Trillions');
  assertEqual(formatAxisCurrency(1e15), '$1,000T', 'Past the trillions, the trillions are grouped');
  assertEqual(formatAxisCurrency(-2e6), '-$2M', 'Negatives keep their sign');
  assertEqual(formatAxisCurrency(-0.4), '$0', 'A tiny negative that rounds away has no sign');
}

function testNiceTicks(): void {
  section('Round axis scale');

  const labels = (max: number) => niceTicks(max).ticks.map(formatAxisCurrency).join(', ');
  assertEqual(labels(4335309), '$0, $2M, $4M, $6M', 'A portfolio in the millions');
  assertEqual(labels(2.4e6), '$0, $1M, $2M, $3M', 'Steps of 1 × 10ⁿ');
  assertEqual(labels(900), '$0, $250, $500, $750, $1k', 'Steps of 2.5 × 10ⁿ where they are whole dollars');
  assertEqual(labels(9), '$0, $5, $10', 'No $2.50 steps, whose labels would round to $3 and $8');
  assertEqual(labels(4), '$0, $1, $2, $3, $4', 'Whole-dollar steps for a tiny series');
  assertEqual(labels(0.5), '$0, $1', 'The step never drops below a dollar');
  assertEqual(labels(0), '$0, $1', 'An empty series gets a one-step axis');
  assertEqual(labels(-5), '$0, $1', 'So does a negative maximum');
  assertEqual(labels(NaN), '$0, $1', 'And a maximum that is not a number');
  const { domain, ticks } = niceTicks(6e6);
  assert(domain[1] === 6e6 && ticks[ticks.length - 1] === 6e6, 'A maximum already on a step gets no extra step');
  assert(
    [9, 90, 900, 9e3, 9e6, 3, 12, 24].every(max => {
      const t = niceTicks(max).ticks;
      const labelsUnique = new Set(t.map(formatAxisCurrency)).size === t.length;
      const evenSteps = t.every((v, i) => i === 0 || Math.abs(v - t[i - 1] - (t[1] - t[0])) < 1e-9);
      return labelsUnique && evenSteps && t[t.length - 1] >= max;
    }),
    'Ticks are evenly spaced, cover the maximum, and format to distinct labels'
  );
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

function testLocalDateStamp(): void {
  section('Local date stamp');
  // Built from local parts, so these hold in any time zone.
  assertEqual(localDateStamp(new Date(2026, 11, 27, 23, 59)), '2026-12-27', 'Late evening keeps the local day');
  assertEqual(localDateStamp(new Date(2027, 0, 5, 0, 1)), '2027-01-05', 'Just after midnight, zero-padded');
}

function runAllTests(): void {
  console.log('\n' + '█'.repeat(60));
  console.log('DISPLAY HELPER TEST SUITE');
  console.log('█'.repeat(60));

  testCompactCurrency();
  testAxisCurrency();
  testNiceTicks();
  testCouplePlan();
  testLocalDateStamp();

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
