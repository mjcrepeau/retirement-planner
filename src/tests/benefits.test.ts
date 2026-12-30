/**
 * Government benefits and minimum withdrawals: CPP and OAS start-age
 * adjustments, RRIF prescribed factors, US RMD start ages, and the
 * early-withdrawal fallback.
 *
 * Expected values are written out from the rules (and, for the RRIF table,
 * from canada.ca), not read from the constants.
 *
 * Run with: npx tsx src/tests/benefits.test.ts
 */

import type { Account, Assumptions, Profile } from '../types';
import { getCountryConfig } from '../countries';
import {
  calculateCPPAdjustment,
  calculateOASAdjustment,
  calculateCanadianRetirementBenefits,
  clampCPPStartAge,
  clampOASStartAge,
} from '../countries/canada/benefits';
import { calculateRRIFMinimum, getRRIFMinimumPercentage } from '../countries/canada/withdrawals';
import { getRMDStartAge } from '../countries/usa/constants';
import { calculateAccumulation } from '../utils/projections';
import { calculateWithdrawals } from '../utils/withdrawals';
import { pinCurrentYear } from '../utils/constants';

pinCurrentYear(2026);

const us = getCountryConfig('US');
const ca = getCountryConfig('CA');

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

function assertApprox(actual: number, expected: number, tolerance: number, message: string): void {
  const diff = Math.abs(actual - expected);
  if (diff <= tolerance) {
    console.log(`  ✓ ${message} (got ${actual.toFixed(4)}, expected ${expected.toFixed(4)})`);
    passed++;
  } else {
    console.error(`  ✗ ${message} (got ${actual.toFixed(4)}, expected ${expected.toFixed(4)}, diff: ${diff.toFixed(4)})`);
    failed++;
  }
}

function section(name: string): void {
  console.log(`\n${'='.repeat(60)}\n${name}\n${'='.repeat(60)}`);
}

function account(overrides: Partial<Account> & Pick<Account, 'id' | 'type'>): Account {
  return {
    name: overrides.id,
    balance: 0,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------

function testCPP(): void {
  section('CPP START AGE');
  // 0.6% less per month before 65, 0.7% more per month after.
  const factors: [number, number][] = [
    [60, 1 - 60 * 0.006], // 0.64
    [62, 1 - 36 * 0.006], // 0.784
    [65, 1],
    [67, 1 + 24 * 0.007], // 1.168
    [70, 1 + 60 * 0.007], // 1.42
  ];
  for (const [age, factor] of factors) {
    assertApprox(calculateCPPAdjustment(age, 1000), 1000 * factor, 1e-9, `CPP at ${age}: ×${factor.toFixed(3)}`);
  }
  assertApprox(calculateCPPAdjustment(60, 1000), 640, 1e-9, 'CPP at 60 = 64% (36% reduction)');
  assertApprox(calculateCPPAdjustment(70, 1000), 1420, 1e-9, 'CPP at 70 = 142% (42% increase)');

  console.log('\n--- Out-of-range start ages are clamped to 60–70 ---');
  assert(clampCPPStartAge(55) === 60 && clampCPPStartAge(75) === 70 && clampCPPStartAge(63) === 63, 'clampCPPStartAge');
  assertApprox(calculateCPPAdjustment(55, 1000), 640, 1e-9, 'CPP "at 55" is paid as at 60');
  assertApprox(calculateCPPAdjustment(75, 1000), 1420, 1e-9, 'CPP "at 75" is paid as at 70');

  console.log('\n--- Through the benefit calculation (annual amount, no OAS) ---');
  const profile: Profile = {
    country: 'CA', currentAge: 60, retirementAge: 60, lifeExpectancy: 90, region: 'ON',
    socialSecurityBenefit: 12000, socialSecurityStartAge: 55, secondaryBenefitAmount: 0,
  };
  const cppAt = (age: number) =>
    calculateCanadianRetirementBenefits(profile, age, 0).find(b => b.benefit === 'cpp')?.annualAmount ?? 0;
  assertApprox(cppAt(59), 0, 0, 'Start age 55 clamps to 60: nothing at 59');
  assertApprox(cppAt(60), 12000 * 0.64, 1e-6, 'Start age 55 clamps to 60: paid at 60 at the age-60 rate');
  const late = { ...profile, socialSecurityStartAge: 72 };
  assertApprox(calculateCanadianRetirementBenefits(late, 69, 0).length, 0, 0, 'Start age 72 clamps to 70: nothing at 69');
  assertApprox(calculateCanadianRetirementBenefits(late, 70, 0)[0]?.annualAmount ?? 0, 12000 * 1.42, 1e-6,
    'Start age 72 clamps to 70: paid at 70 at the age-70 rate');

  // No start age (an older or imported plan): the form shows 65, so the
  // engine pays from 65 at the age-65 amount rather than never.
  const unset = { ...profile, socialSecurityStartAge: undefined };
  assertApprox(calculateCanadianRetirementBenefits(unset, 64, 0).length, 0, 0, 'No start age: nothing at 64');
  assertApprox(calculateCanadianRetirementBenefits(unset, 65, 0)[0]?.annualAmount ?? 0, 12000, 1e-6,
    'No start age: paid from 65, as the form shows');
}

function testOAS(): void {
  section('OAS DEFERRAL AND THE 75+ INCREASE');
  // 0.6% more per month deferred past 65; 10% more from 75, on top.
  const factors: [number, number][] = [
    [65, 1],
    [67, 1 + 24 * 0.006], // 1.144
    [70, 1 + 60 * 0.006], // 1.36
  ];
  for (const [start, factor] of factors) {
    assertApprox(calculateOASAdjustment(start, 700), 700 * factor, 1e-9, `OAS started at ${start}: ×${factor.toFixed(3)}`);
    assertApprox(calculateOASAdjustment(start, 700, 74), 700 * factor, 1e-9, `OAS started at ${start}, paid at 74: no 75+ increase`);
    assertApprox(calculateOASAdjustment(start, 700, 75), 700 * factor * 1.1, 1e-9, `OAS started at ${start}, paid at 75: ×1.10 on top`);
    assertApprox(calculateOASAdjustment(start, 700, 90), 700 * factor * 1.1, 1e-9, `OAS started at ${start}, paid at 90: ×1.10 on top`);
  }
  assertApprox(calculateOASAdjustment(70, 1000, 75), 1496, 1e-9, 'OAS deferred to 70, at 75: 136% × 110% = 149.6%');

  console.log('\n--- Out-of-range start ages are clamped to 65–70 ---');
  assert(clampOASStartAge(60) === 65 && clampOASStartAge(72) === 70 && clampOASStartAge(68) === 68, 'clampOASStartAge');
  assertApprox(calculateOASAdjustment(60, 700), 700, 1e-9, 'OAS "at 60" is paid as at 65 (no early reduction)');
  assertApprox(calculateOASAdjustment(72, 700), 700 * 1.36, 1e-9, 'OAS "at 72" is paid as at 70');

  console.log('\n--- Through the benefit calculation (no clawback at zero income) ---');
  const profile: Profile = {
    country: 'CA', currentAge: 60, retirementAge: 60, lifeExpectancy: 95, region: 'ON',
    secondaryBenefitStartAge: 60, secondaryBenefitAmount: 8400,
  };
  const oasAt = (p: Profile, age: number) =>
    calculateCanadianRetirementBenefits(p, age, 0).find(b => b.benefit === 'oas')?.annualAmount ?? 0;
  assertApprox(oasAt(profile, 64), 0, 0, 'Start age 60 clamps to 65: nothing at 64');
  assertApprox(oasAt(profile, 65), 8400, 1e-6, 'Start age 60 clamps to 65: full amount at 65');
  assertApprox(oasAt(profile, 75), 8400 * 1.1, 1e-6, 'Started at 65, at 75: +10%');
  const deferred = { ...profile, secondaryBenefitStartAge: 74 };
  assertApprox(oasAt(deferred, 69), 0, 0, 'Start age 74 clamps to 70: nothing at 69');
  assertApprox(oasAt(deferred, 70), 8400 * 1.36, 1e-6, 'Start age 74 clamps to 70: deferred amount at 70');
  assertApprox(oasAt(deferred, 75), 8400 * 1.36 * 1.1, 1e-6, 'Deferred to 70, at 75: +10% of the deferred amount');
}

// Prescribed factors for RRIFs entered into after 1992 ("All other RRIFs"),
// canada.ca "Chart – Prescribed factors":
// https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/completing-slips-summaries/t4rsp-t4rif-information-returns/payments/chart-prescribed-factors.html
const CRA_RRIF_FACTORS: Record<number, number> = {
  71: 0.0528, 72: 0.0540, 73: 0.0553, 74: 0.0567, 75: 0.0582, 76: 0.0598,
  77: 0.0617, 78: 0.0636, 79: 0.0658, 80: 0.0682, 81: 0.0708, 82: 0.0738,
  83: 0.0771, 84: 0.0808, 85: 0.0851, 86: 0.0899, 87: 0.0955, 88: 0.1021,
  89: 0.1099, 90: 0.1192, 91: 0.1306, 92: 0.1449, 93: 0.1634, 94: 0.1879,
  95: 0.2000, // 95 or older
};

function testRRIF(): void {
  section('RRIF PRESCRIBED FACTORS');
  for (let age = 71; age <= 100; age++) {
    const expected = CRA_RRIF_FACTORS[Math.min(age, 95)];
    assertApprox(getRRIFMinimumPercentage(age), expected, 1e-12, `Factor at ${age} (January 1) = ${expected}`);
  }
  console.log('\n--- Below 71: 1 / (90 − age) ---');
  for (const age of [50, 55, 60, 64, 65, 69, 70]) {
    assertApprox(getRRIFMinimumPercentage(age), 1 / (90 - age), 1e-12, `Factor at ${age} = 1/${90 - age}`);
  }

  console.log('\n--- Minimums by account type (age attained in the year; factor by age on January 1) ---');
  const balance = 100000;
  assertApprox(calculateRRIFMinimum(65, balance, 'rrif'), balance / (90 - 64), 1e-6, 'RRIF at 65: 1/26 (age 64 on Jan 1)');
  assertApprox(calculateRRIFMinimum(60, balance, 'lif'), balance / (90 - 59), 1e-6, 'LIF at 60: 1/31');
  assertApprox(calculateRRIFMinimum(72, balance, 'rrif'), balance * 0.0528, 1e-6, 'RRIF at 72: 5.28%');
  assertApprox(calculateRRIFMinimum(96, balance, 'rrif'), balance * 0.20, 1e-6, 'RRIF at 96: 20%');
  for (const type of ['rrsp', 'employer_rrsp', 'lira', 'fhsa']) {
    assertApprox(calculateRRIFMinimum(71, balance, type), 0, 0, `${type} at 71 (conversion year): no minimum`);
    assertApprox(calculateRRIFMinimum(72, balance, type), balance * 0.0528, 1e-6, `${type} at 72: first minimum, 5.28%`);
    assertApprox(calculateRRIFMinimum(65, balance, type), 0, 0, `${type} at 65: no minimum before conversion`);
  }
  for (const type of ['tfsa', 'non_registered']) {
    assertApprox(calculateRRIFMinimum(80, balance, type), 0, 0, `${type}: never a minimum`);
  }
  assertApprox(ca.getRMDStartAge(1950), 72, 0, 'Canada: first RRSP-family minimum at 72, whatever the birth year');

  console.log('\n--- In the engine: a RRIF held at 65 pays its minimum with nothing to spend ---');
  const profile: Profile = {
    country: 'CA', currentAge: 65, retirementAge: 65, lifeExpectancy: 68, region: 'ON',
    secondaryBenefitAmount: 0,
  };
  const accounts = [account({ id: 'rrif', type: 'rrif', balance: 260000 })];
  const assumptions: Assumptions = { inflationRate: 0, safeWithdrawalRate: 0, retirementReturnRate: 0 };
  const result = calculateWithdrawals(accounts, profile, assumptions, calculateAccumulation(accounts, profile, ca), ca, []);
  let remaining = 260000;
  for (const row of result.yearlyWithdrawals) {
    const expected = remaining / (90 - (row.age - 1));
    assertApprox(row.withdrawals.rrif, expected, 0.01, `Age ${row.age}: 1/${90 - (row.age - 1)} of $${remaining.toFixed(0)}`);
    remaining -= expected;
  }
}

function testUSRMD(): void {
  section('US RMD START AGE (SECURE 2.0)');
  const expected: [number, number][] = [[1958, 73], [1959, 73], [1960, 75], [1961, 75]];
  for (const [birthYear, age] of expected) {
    assertApprox(getRMDStartAge(birthYear), age, 0, `Born ${birthYear}: RMDs from ${age}`);
    assertApprox(us.getRMDStartAge(birthYear), age, 0, `US config, born ${birthYear}: ${age}`);
  }

  console.log('\n--- RMD taken although the configured start age is later ---');
  // Age 71 in 2026 → born 1955 → RMDs from 73 (Uniform Lifetime divisor 26.5).
  // Nothing to spend, so the RMD is the only withdrawal.
  const run = (currentAge: number) => {
    const profile: Profile = {
      country: 'US', currentAge, retirementAge: currentAge, lifeExpectancy: currentAge + 10,
      region: 'TX', filingStatus: 'single', stateTaxRate: 0,
    };
    const accounts = [
      account({ id: 'ira', type: 'traditional_ira', balance: 530000, withdrawalRules: { startAge: 80 } }),
      account({ id: 'roth', type: 'roth_ira', balance: 100000 }),
    ];
    const assumptions: Assumptions = { inflationRate: 0, safeWithdrawalRate: 0, retirementReturnRate: 0 };
    return calculateWithdrawals(accounts, profile, assumptions, calculateAccumulation(accounts, profile, us), us, []);
  };
  const born1955 = run(71).yearlyWithdrawals;
  const at = (rows: typeof born1955, age: number) => rows.find(r => r.age === age)!;
  assertApprox(at(born1955, 72).withdrawals.ira, 0, 0, 'Born 1955, age 72: no RMD yet');
  assertApprox(at(born1955, 73).withdrawals.ira, 530000 / 26.5, 0.01, 'Born 1955, age 73: RMD of 1/26.5 despite start age 80');
  assertApprox(at(born1955, 74).withdrawals.ira, (530000 - 20000) / 25.5, 0.01, 'Born 1955, age 74: 1/25.5 of what is left');
  // Age 66 in 2026 → born 1960 → RMDs from 75 (divisor 24.6).
  const born1960 = run(66).yearlyWithdrawals;
  assertApprox(at(born1960, 73).withdrawals.ira, 0, 0, 'Born 1960, age 73: no RMD');
  assertApprox(at(born1960, 74).withdrawals.ira, 0, 0, 'Born 1960, age 74: no RMD');
  assertApprox(at(born1960, 71).rmdAmount + at(born1960, 74).rmdAmount, 0, 0, 'Born 1960: rmdAmount 0 before 75');
  assertApprox(at(born1960, 75).withdrawals.ira, 530000 / 24.6, 0.01, 'Born 1960, age 75: first RMD, 1/24.6');

  console.log('\n--- Each account pays its own RMD ---');
  // Two traditional accounts at 73 (born 1953): each owes 1/26.5 of its own
  // balance, not the total from whichever is listed first.
  const profile: Profile = {
    country: 'US', currentAge: 73, retirementAge: 73, lifeExpectancy: 75,
    region: 'TX', filingStatus: 'single', stateTaxRate: 0,
  };
  const accounts = [
    account({ id: 'k', type: 'traditional_401k', balance: 265000 }),
    account({ id: 'ira', type: 'traditional_ira', balance: 530000 }),
  ];
  const assumptions: Assumptions = { inflationRate: 0, safeWithdrawalRate: 0, retirementReturnRate: 0 };
  const [first] = calculateWithdrawals(
    accounts, profile, assumptions, calculateAccumulation(accounts, profile, us), us, []
  ).yearlyWithdrawals;
  assertApprox(first.withdrawals.k, 265000 / 26.5, 0.01, 'The 401(k) pays 1/26.5 of its own balance');
  assertApprox(first.withdrawals.ira, 530000 / 26.5, 0.01, 'The IRA pays 1/26.5 of its own balance');
  assertApprox(first.rmdAmount, 795000 / 26.5, 0.01, 'The year\'s RMD is their sum');
}

function testEarlyWithdrawalFallback(): void {
  section('EARLY-WITHDRAWAL FALLBACK');
  // Retired at 50 with every account locked until a later age: the engine
  // draws penalty-free accounts first (Roth, taxable, HSA), the penalized
  // traditional IRA last, with a 10% penalty on what it takes.
  const profile: Profile = {
    country: 'US', currentAge: 50, retirementAge: 50, lifeExpectancy: 50,
    region: 'TX', filingStatus: 'single', stateTaxRate: 0,
  };
  const make = (rothBalance: number) => [
    account({ id: 'ira', type: 'traditional_ira', balance: 500000 }), // default start 60
    account({ id: 'hsa', type: 'hsa', balance: 3000, withdrawalRules: { startAge: 70 } }),
    account({ id: 'brokerage', type: 'taxable', balance: 5000, costBasis: 5000, withdrawalRules: { startAge: 70 } }),
    account({ id: 'roth', type: 'roth_ira', balance: rothBalance, withdrawalRules: { startAge: 65 } }),
  ];
  const yearOne = (accounts: Account[], rate: number) => {
    const assumptions: Assumptions = { inflationRate: 0, safeWithdrawalRate: rate, retirementReturnRate: 0 };
    const acc = calculateAccumulation(accounts, profile, us);
    return calculateWithdrawals(accounts, profile, assumptions, acc, us, []).yearlyWithdrawals[0];
  };

  // Need: 4% of $510,000 = $20,400. Roth $2,000, taxable $5,000, HSA $3,000
  // first ($10,000), then $10,400 from the IRA with a $1,040 penalty.
  const short = yearOne(make(2000), 0.04);
  assertApprox(short.targetSpending, 20400, 0.01, 'Need $20,400');
  assertApprox(short.withdrawals.roth, 2000, 0.01, 'Roth drained first');
  assertApprox(short.withdrawals.brokerage, 5000, 0.01, 'Taxable drained next');
  assertApprox(short.withdrawals.hsa, 3000, 0.01, 'HSA drained next');
  assertApprox(short.withdrawals.ira, 10400, 0.01, 'IRA covers the rest');
  assertApprox(short.totalPenalties, 1040, 0.01, 'Penalty = 10% of the IRA withdrawal');
  assert(short.earlyWithdrawalPenalties.length === 1 && short.earlyWithdrawalPenalties[0].accountId === 'ira',
    'Only the IRA is penalized');
  assertApprox(short.spendingShortfall, 0, 0, 'No shortfall');

  // A Roth large enough for the whole need: nothing else is touched, no penalty.
  const ample = yearOne(make(100000), 0.02);
  // 2% of $608,000 = $12,160.
  assertApprox(ample.withdrawals.roth, 12160, 0.01, 'Roth alone covers $12,160');
  assertApprox(ample.withdrawals.brokerage + ample.withdrawals.hsa + ample.withdrawals.ira, 0, 0,
    'Nothing taken from the other accounts');
  assertApprox(ample.totalPenalties, 0, 0, 'No penalty');
}

testCPP();
testOAS();
testRRIF();
testUSRMD();
testEarlyWithdrawalFallback();

console.log(`\n${'='.repeat(60)}\nBENEFITS SUMMARY\n${'='.repeat(60)}`);
console.log(`  ✓ Passed: ${passed}`);
console.log(`  ✗ Failed: ${failed}`);
console.log(`  Total: ${passed + failed}\n${'='.repeat(60)}\n`);
if (failed > 0) process.exit(1);
