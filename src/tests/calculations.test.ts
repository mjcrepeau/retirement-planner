/**
 * Retirement Calculator Math Tests
 *
 * This file tests all the core financial calculations to ensure accuracy.
 * Run with: npx tsx src/tests/calculations.test.ts
 */

import { calculateAccumulation, effectiveRetirementAge } from '../utils/projections';
import { calculateWithdrawals } from '../utils/withdrawals';
import { calculateIncomeStreamBenefits, isStreamActive } from '../utils/incomeStreams';
import {
  calculateFederalIncomeTax,
  calculateTotalFederalTax,
  calculateStateTax,
  calculateCapitalGainsTax,
  getStandardDeduction,
} from '../utils/taxes';
import { calculateSeniorDeduction, calculateTaxableSocialSecurity, calculateNetInvestmentIncomeTax } from '../countries/usa/taxes';
import { getRMDDivisor, pinCurrentYear } from '../utils/constants';
import { Account, Profile, Assumptions, IncomeStream, RetirementResult } from '../types';
import { getCountryConfig } from '../countries';
import {
  calculateEmployerContribution,
  convertLegacyMatch,
  matchPercentOfSalary,
} from '../utils/employerContributions';
import { checkContributionLimits } from '../countries/usa/contributionLimits';
import {
  activeSpendingSteps,
  nextSpendingStep,
  orderSpendingSteps,
  sortedSpendingSteps,
  spendingAtAge,
  spendingStepErrors,
} from '../utils/spending';
import { calculateRequiredPortfolio } from '../utils/requiredPortfolio';
import { calculatePlanFixes, type PlanInputs } from '../utils/planFixes';
import { resolvePlanInputs } from '../utils/planInputs';
import { describePlanFixes } from '../utils/planFixText';
import { calculateRetirementPhase } from '../hooks/useRetirementCalc';
import { applyReturnScenario, returnAdjustment } from '../utils/returnScenarios';
import { employerSubAccountId, withEmployerSubAccounts } from '../utils/employerSubAccounts';
import {
  birthYearFromAge,
  chosenWithdrawalRules,
  getDefaultWithdrawalAge,
  getMaxWithdrawalAge,
  owesMinimumEveryYear,
  withWithdrawalAge,
} from '../utils/withdrawalDefaults';
import { OAS_MAX_MONTHLY, OAS_CLAWBACK_THRESHOLD } from '../countries/canada/constants';
import {
  calculateOASClawback,
  calculateCanadianRetirementBenefits,
  calculateCPPAdjustment,
  calculateOASAdjustment,
} from '../countries/canada/benefits';
import { parseNumberInput } from '../utils/parseNumber';

// Get US config for tests
const usConfig = getCountryConfig('US');

// Results depend on the calendar year (tax tables are indexed from 2027), so
// pin it rather than read the clock.
pinCurrentYear(2026);

// Test utilities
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

function assertApprox(actual: number, expected: number, tolerance: number, message: string): void {
  const diff = Math.abs(actual - expected);
  if (diff <= tolerance) {
    console.log(`  ✓ ${message} (got ${actual.toFixed(2)}, expected ${expected.toFixed(2)})`);
    passedTests++;
  } else {
    console.error(`  ✗ ${message} (got ${actual.toFixed(2)}, expected ${expected.toFixed(2)}, diff: ${diff.toFixed(2)})`);
    failedTests++;
  }
}

function section(name: string): void {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`${name}`);
  console.log('='.repeat(60));
}

// =============================================================================
// TAX CALCULATION TESTS
// =============================================================================

function testTaxCalculations(): void {
  section('TAX CALCULATIONS');

  console.log('\n--- Federal Income Tax (Married Filing Jointly) ---');

  // Standard deduction is $33,200 for MFJ in 2027
  // So taxable income = gross - 33200

  // Test 1: Income fully covered by standard deduction
  const tax1 = calculateFederalIncomeTax(0, 'married_filing_jointly');
  assertApprox(tax1, 0, 0.01, 'Zero taxable income = $0 tax');

  // Test 2: Income in 10% bracket only
  // 10% bracket: $0 - $25,600
  // Tax on $20,000 = $20,000 * 0.10 = $2,000
  const tax2 = calculateFederalIncomeTax(20000, 'married_filing_jointly');
  assertApprox(tax2, 2000, 0.01, '$20k taxable income = $2,000 tax (10% bracket)');

  // Test 3: Income spanning 10% and 12% brackets
  // 10% on first $25,600 = $2,560
  // 12% on next $24,400 = $2,928
  // Total = $5,488
  const tax3 = calculateFederalIncomeTax(50000, 'married_filing_jointly');
  assertApprox(tax3, 5488, 0.01, '$50k taxable income = $5,488 tax (10% + 12% brackets)');

  // Test 4: Income in 12% bracket (top of 12% bracket is now $104,050)
  // 10% on $25,600 = $2,560
  // 12% on $74,400 ($100,000 - $25,600) = $8,928
  // Total = $11,488
  const tax4 = calculateFederalIncomeTax(100000, 'married_filing_jointly');
  assertApprox(tax4, 11488, 0.01, '$100k taxable income = $11,488 tax');

  console.log('\n--- Federal Income Tax (Single) ---');

  // Single 10% bracket: $0 - $12,800
  // Single 12% bracket: $12,800 - $52,025
  const tax5 = calculateFederalIncomeTax(30000, 'single');
  // 10% on $12,800 = $1,280
  // 12% on $17,200 = $2,064
  // Total = $3,344
  assertApprox(tax5, 3344, 0.01, '$30k taxable income (single) = $3,344 tax');

  console.log('\n--- Standard Deduction ---');

  const stdMFJ = getStandardDeduction('married_filing_jointly');
  assertApprox(stdMFJ, 33200, 0.01, 'MFJ standard deduction = $33,200');

  const stdSingle = getStandardDeduction('single');
  assertApprox(stdSingle, 16600, 0.01, 'Single standard deduction = $16,600');

  console.log('\n--- State Tax ---');

  const stateTax1 = calculateStateTax(50000, 0.05);
  assertApprox(stateTax1, 2500, 0.01, '$50k at 5% state tax = $2,500');

  const stateTax2 = calculateStateTax(-1000, 0.05);
  assertApprox(stateTax2, 0, 0.01, 'Negative taxable income = $0 state tax');

  console.log('\n--- Capital Gains Tax (MFJ) ---');

  // 0% up to $102,100
  // 15% from $102,100 to $633,600
  const cgTax1 = calculateCapitalGainsTax(50000, 0, 'married_filing_jointly');
  assertApprox(cgTax1, 0, 0.01, '$50k capital gains with $0 other income = $0 (0% bracket)');

  const cgTax2 = calculateCapitalGainsTax(50000, 100000, 'married_filing_jointly');
  // With $100k ordinary income, taxable = $66,800 after standard deduction
  // Room in 0% bracket ($102,100): $35,300 of gains at 0%
  // Remaining $14,700 at 15% = $2,205.00
  assertApprox(cgTax2, 2205.00, 0.01, '$50k cap gains with $100k income (partial 0% bracket)');
}

// =============================================================================
// RMD TESTS
// =============================================================================

function testRMDCalculations(): void {
  section('RMD CALCULATIONS');

  // RMD starts at age 73
  const divisor72 = getRMDDivisor(72);
  assertApprox(divisor72, 0, 0.01, 'No RMD at age 72 (divisor = 0)');

  const divisor73 = getRMDDivisor(73);
  assertApprox(divisor73, 26.5, 0.01, 'RMD divisor at age 73 = 26.5');

  const divisor80 = getRMDDivisor(80);
  assertApprox(divisor80, 20.2, 0.01, 'RMD divisor at age 80 = 20.2');

  const divisor90 = getRMDDivisor(90);
  assertApprox(divisor90, 12.2, 0.01, 'RMD divisor at age 90 = 12.2');

  // Test RMD calculation
  const balance = 1000000;
  const rmd73 = balance / 26.5;
  assertApprox(rmd73, 37735.85, 0.01, '$1M balance at 73 → RMD = $37,735.85');
}

// =============================================================================
// ACCUMULATION PHASE TESTS
// =============================================================================

function testAccumulationPhase(): void {
  section('ACCUMULATION PHASE');

  console.log('\n--- Simple Growth Test ---');

  // Single account, no contributions, just growth
  const account1: Account = {
    id: 'test1',
    name: 'Test 401k',
    type: 'traditional_401k',
    balance: 100000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0.07,
  };

  const profile1: Profile = {
    currentAge: 30,
    retirementAge: 31, // 1 year
    lifeExpectancy: 90,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };

  const result1 = calculateAccumulation([account1], profile1, usConfig);

  // After 1 year at 7%: $100,000 * 1.07 = $107,000
  assertApprox(result1.totalAtRetirement, 107000, 0.01, '$100k at 7% for 1 year = $107,000');

  console.log('\n--- Compound Growth Test (10 years) ---');

  const profile2: Profile = {
    ...profile1,
    retirementAge: 40, // 10 years
  };

  const result2 = calculateAccumulation([account1], profile2, usConfig);

  // After 10 years at 7%: $100,000 * (1.07)^10 = $196,715.14
  const expected10yr = 100000 * Math.pow(1.07, 10);
  assertApprox(result2.totalAtRetirement, expected10yr, 0.01, '$100k at 7% for 10 years = $196,715');

  console.log('\n--- Growth with Contributions ---');

  const account2: Account = {
    ...account1,
    annualContribution: 10000,
    contributionGrowthRate: 0,
  };

  const profile3: Profile = {
    ...profile1,
    retirementAge: 31, // 1 year
  };

  const result3 = calculateAccumulation([account2], profile3, usConfig);

  // Year 1: $100,000 * 1.07 + $10,000 = $117,000
  assertApprox(result3.totalAtRetirement, 117000, 0.01, '$100k + $10k contribution at 7% = $117,000');

  console.log('\n--- Employer Match Test ---');

  const account3: Account = {
    ...account2,
    employerMatchPercent: 0.5, // 50% match
    employerMatchLimit: 3000, // Up to $3000
  };

  const result4 = calculateAccumulation([account3], profile3, usConfig);

  // Match = min($10,000 * 0.5, $3000) = $3,000
  // Year 1: $100,000 * 1.07 + $10,000 + $3,000 = $120,000
  assertApprox(result4.totalAtRetirement, 120000, 0.01, 'With 50% match up to $3k = $120,000');

  console.log('\n--- Contribution Growth Test ---');

  const account4: Account = {
    id: 'test4',
    name: 'Test',
    type: 'traditional_401k',
    balance: 0, // Start with $0
    annualContribution: 10000,
    contributionGrowthRate: 0.03, // 3% growth
    returnRate: 0.07,
  };

  const profile4: Profile = {
    ...profile1,
    currentAge: 30,
    retirementAge: 32, // 2 years
  };

  const result5 = calculateAccumulation([account4], profile4, usConfig);

  // Year 1: $0 * 1.07 + $10,000 = $10,000
  // Year 2: $10,000 * 1.07 + $10,300 = $21,000
  assertApprox(result5.totalAtRetirement, 21000, 1, '2 years of contributions with growth');

  // Each row records the contribution made during the year starting at that
  // age; the retirement-age row starts no working year, so it records none.
  const contribRows = result5.yearlyBalances.map(y => y.contributions['test4']);
  assertApprox(contribRows[0], 10000, 0.01, 'Age 30 row: the $10,000 contributed during age 30');
  assertApprox(contribRows[1], 10300, 0.01, 'Age 31 row: the grown $10,300 contribution');
  assertApprox(contribRows[2], 0, 0.01, 'Retirement-age row records no contribution');
  assertApprox(
    contribRows.reduce((sum, c) => sum + c, 0),
    20300,
    0.01,
    'Row contributions sum to the two contributions actually made'
  );

  const alreadyRetired = calculateAccumulation(
    [account4],
    { ...profile4, retirementAge: 30 },
    usConfig
  );
  assertApprox(
    alreadyRetired.yearlyBalances[0].contributions['test4'],
    0,
    0.01,
    'Retiring now: the only row records no contribution'
  );

  console.log('\n--- Tax Treatment Breakdown ---');

  const accounts: Account[] = [
    {
      id: 'trad',
      name: 'Traditional',
      type: 'traditional_401k',
      balance: 100000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0,
    },
    {
      id: 'roth',
      name: 'Roth',
      type: 'roth_ira',
      balance: 50000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0,
    },
  ];

  const result6 = calculateAccumulation(accounts, profile3, usConfig);

  assertApprox(result6.breakdownByGroup.traditional, 100000, 0.01, 'Traditional = $100,000');
  assertApprox(result6.breakdownByGroup.roth, 50000, 0.01, 'Roth = $50,000');
  assertApprox(result6.totalAtRetirement, 150000, 0.01, 'Total = $150,000');
}

// =============================================================================
// WITHDRAWAL PHASE TESTS
// =============================================================================

function testWithdrawalPhase(): void {
  section('WITHDRAWAL PHASE');

  console.log('\n--- Basic Withdrawal Test ---');

  const account: Account = {
    id: 'test',
    name: 'Traditional 401k',
    type: 'traditional_401k',
    balance: 1000000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };

  const profile: Profile = {
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 66, // Just 1 year of retirement
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };

  const assumptions: Assumptions = {
    inflationRate: 0,
    safeWithdrawalRate: 0.04,
    retirementReturnRate: 0,
  };

  const accumulation = calculateAccumulation([account], profile, usConfig);
  const result = calculateWithdrawals([account], profile, assumptions, accumulation, usConfig);

  // 4% of $1M = $40,000 annual withdrawal
  assertApprox(result.sustainableAnnualWithdrawal, 40000, 0.01, '4% SWR on $1M = $40,000/year');
  assertApprox(result.sustainableMonthlyWithdrawal, 40000 / 12, 0.01, 'Monthly = $3,333.33');

  console.log('\n--- Withdrawal Order Test (Pre-RMD) ---');

  // Before age 73, should fill tax brackets with traditional, then use Roth
  const accounts: Account[] = [
    {
      id: 'trad',
      name: 'Traditional',
      type: 'traditional_401k',
      balance: 500000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0,
    },
    {
      id: 'roth',
      name: 'Roth',
      type: 'roth_ira',
      balance: 500000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0,
    },
  ];

  const profile2: Profile = {
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 66,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };

  const accumulation2 = calculateAccumulation(accounts, profile2, usConfig);
  const result2 = calculateWithdrawals(accounts, profile2, assumptions, accumulation2, usConfig);

  assert(result2.yearlyWithdrawals.length > 0, 'Has withdrawal data');

  const firstYear = result2.yearlyWithdrawals[0];
  assert(firstYear.totalWithdrawal > 0, 'Has withdrawals in first year');

  console.log('\n--- Social Security Integration ---');

  const profileSS: Profile = {
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 68,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
    socialSecurityBenefit: 30000,
    socialSecurityStartAge: 67,
  };

  const assumptionsSS: Assumptions = {
    inflationRate: 0, // No inflation for simpler testing
    safeWithdrawalRate: 0.04,
    retirementReturnRate: 0,
  };

  const accumulationSS = calculateAccumulation([account], profileSS, usConfig);
  const resultSS = calculateWithdrawals([account], profileSS, assumptionsSS, accumulationSS, usConfig);

  // At age 65-66: No SS, full withdrawal needed
  // At age 67: SS kicks in, withdrawal should decrease
  const age65 = resultSS.yearlyWithdrawals.find(y => y.age === 65);
  const age67 = resultSS.yearlyWithdrawals.find(y => y.age === 67);

  assert(age65 !== undefined, 'Has data for age 65');
  assert(age67 !== undefined, 'Has data for age 67');

  if (age65 && age67) {
    assertApprox(age65.governmentBenefitIncome, 0, 0.01, 'No SS income at age 65');
    assertApprox(age67.governmentBenefitIncome, 30000, 0.01, 'SS income at age 67 = $30,000');

    // Total withdrawal should decrease when SS starts
    assert(
      age67.totalWithdrawal < age65.totalWithdrawal,
      `Withdrawal decreases when SS starts ($${age67.totalWithdrawal.toFixed(0)} < $${age65.totalWithdrawal.toFixed(0)})`
    );

    // But gross income should be similar (tracking target spending)
    const incomeDiff = Math.abs(age67.grossIncome - age65.grossIncome);
    assert(
      incomeDiff < 1000,
      `Gross income stays roughly constant ($${age65.grossIncome.toFixed(0)} vs $${age67.grossIncome.toFixed(0)})`
    );
  }

  console.log('\n--- RMD Enforcement Test ---');

  const profileRMD: Profile = {
    currentAge: 72,
    retirementAge: 72,
    lifeExpectancy: 75,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };

  const assumptionsRMD: Assumptions = {
    inflationRate: 0,
    safeWithdrawalRate: 0.01, // Very low SWR to test RMD floor
    retirementReturnRate: 0,
  };

  const accumulationRMD = calculateAccumulation([account], profileRMD, usConfig);
  const resultRMD = calculateWithdrawals([account], profileRMD, assumptionsRMD, accumulationRMD, usConfig);

  const age73 = resultRMD.yearlyWithdrawals.find(y => y.age === 73);

  if (age73) {
    // RMD at 73 = $1M / 26.5 = $37,735.85
    // 1% SWR = $10,000, but RMD forces higher
    assert(
      age73.rmdAmount > 30000,
      `RMD at 73 is enforced ($${age73.rmdAmount.toFixed(0)})`
    );
    assert(
      age73.totalWithdrawal >= age73.rmdAmount,
      `Total withdrawal >= RMD ($${age73.totalWithdrawal.toFixed(0)} >= $${age73.rmdAmount.toFixed(0)})`
    );
  }
}

// =============================================================================
// INCOME CONTINUITY TEST (FOR THE BUG)
// =============================================================================

function testIncomeContinuity(): void {
  section('INCOME CONTINUITY TEST (BUG INVESTIGATION)');

  console.log('\n--- Testing income around SS start and RMD start ---');

  const account: Account = {
    id: 'test',
    name: 'Traditional 401k',
    type: 'traditional_401k',
    balance: 2000000, // $2M portfolio
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };

  const profile: Profile = {
    currentAge: 35,
    retirementAge: 65,
    lifeExpectancy: 90,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
    socialSecurityBenefit: 30000,
    socialSecurityStartAge: 67,
  };

  const assumptions: Assumptions = {
    inflationRate: 0.03,
    safeWithdrawalRate: 0.04,
    retirementReturnRate: 0.05,
  };

  // Use $2M as if it's the retirement balance directly
  const mockAccumulation = {
    yearlyBalances: [],
    finalBalances: { test: 2000000 },
    totalAtRetirement: 2000000,
    breakdownByTaxTreatment: { pretax: 2000000, roth: 0, taxable: 0, hsa: 0 },
  };

  const result = calculateWithdrawals([account], profile, assumptions, mockAccumulation);

  console.log('\n  Year-by-year income analysis (ages 65-75):');
  console.log('  Age | Target   | SS       | Withdrawal | Gross    | Taxes    | After-Tax');
  console.log('  ' + '-'.repeat(75));

  let previousAfterTax = 0;
  let anomalyDetected = false;

  for (const year of result.yearlyWithdrawals) {
    if (year.age >= 65 && year.age <= 75) {
      const row = [
        year.age.toString().padStart(3),
        `$${(year.targetSpending / 1000).toFixed(1)}k`.padStart(8),
        `$${(year.governmentBenefitIncome / 1000).toFixed(1)}k`.padStart(8),
        `$${(year.totalWithdrawal / 1000).toFixed(1)}k`.padStart(10),
        `$${(year.grossIncome / 1000).toFixed(1)}k`.padStart(8),
        `$${(year.totalTax / 1000).toFixed(1)}k`.padStart(8),
        `$${(year.afterTaxIncome / 1000).toFixed(1)}k`.padStart(9),
      ].join(' | ');
      console.log(`  ${row}`);

      // Check for anomalies - after-tax income should grow roughly with inflation
      if (previousAfterTax > 0) {
        const expectedGrowth = previousAfterTax * 1.03; // 3% inflation
        const actualGrowth = year.afterTaxIncome;
        const deviation = Math.abs(actualGrowth - expectedGrowth) / expectedGrowth;

        // If after-tax income drops more than 5% from expected, flag it
        if (deviation > 0.10 && actualGrowth < expectedGrowth) {
          console.log(`  ⚠️  ANOMALY: After-tax income at age ${year.age} dropped unexpectedly!`);
          anomalyDetected = true;
        }
      }

      previousAfterTax = year.afterTaxIncome;
    }
  }

  console.log('');

  // The specific issue: SS is inflated from current age (35), but target spending
  // is based on retirement portfolio. Let's trace the calculation:
  console.log('\n--- Social Security Inflation Analysis ---');

  const ssAt67YearsFromNow = 67 - 35; // 32 years
  const ssAt67Inflated = 30000 * Math.pow(1.03, ssAt67YearsFromNow);
  console.log(`  SS at 67 (years from now: ${ssAt67YearsFromNow}): $${ssAt67Inflated.toFixed(0)}`);

  const targetAt65 = 2000000 * 0.04;
  const targetAt67 = targetAt65 * Math.pow(1.03, 2);
  console.log(`  Target spending at 65: $${targetAt65.toFixed(0)}`);
  console.log(`  Target spending at 67: $${targetAt67.toFixed(0)}`);
  console.log(`  Difference (what needs to be withdrawn): $${(targetAt67 - ssAt67Inflated).toFixed(0)}`);

  if (ssAt67Inflated > targetAt67) {
    console.log('\n  ⚠️  BUG FOUND: Social Security exceeds target spending!');
    console.log('  This happens because SS is inflated from current age (35),');
    console.log('  but target spending is based on portfolio at retirement.');
  }

  if (!anomalyDetected) {
    console.log('  ✓ No major income anomalies detected in ages 65-75');
  }
}

// =============================================================================
// EDGE CASE TESTS
// =============================================================================

function testEdgeCases(): void {
  section('EDGE CASES');

  console.log('\n--- Zero Balance Accounts ---');

  const emptyAccount: Account = {
    id: 'empty',
    name: 'Empty',
    type: 'traditional_401k',
    balance: 0,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0.07,
  };

  const profile: Profile = {
    currentAge: 30,
    retirementAge: 65,
    lifeExpectancy: 90,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };

  const result = calculateAccumulation([emptyAccount], profile, usConfig);
  assertApprox(result.totalAtRetirement, 0, 0.01, 'Empty account stays at $0');

  console.log('\n--- Very Short Retirement ---');

  const shortProfile: Profile = {
    ...profile,
    retirementAge: 65,
    lifeExpectancy: 66, // 1 year retirement
  };

  const account: Account = {
    id: 'test',
    name: 'Test',
    type: 'traditional_401k',
    balance: 1000000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };

  const assumptions: Assumptions = {
    inflationRate: 0.03,
    safeWithdrawalRate: 0.04,
    retirementReturnRate: 0.05,
  };

  const accumulation = calculateAccumulation([account], shortProfile, usConfig);
  const withdrawal = calculateWithdrawals([account], shortProfile, assumptions, accumulation, usConfig);

  assert(withdrawal.yearlyWithdrawals.length >= 1, 'Has at least 1 year of withdrawals');

  console.log('\n--- Very Long Retirement ---');

  const longProfile: Profile = {
    ...profile,
    retirementAge: 40,
    lifeExpectancy: 100, // 60 years of retirement
  };

  const longResult = calculateWithdrawals([account], longProfile, assumptions, calculateAccumulation([account], longProfile, usConfig), usConfig);

  assert(longResult.yearlyWithdrawals.length === 61, 'Has 61 years of withdrawal data (40-100 inclusive)');

  console.log('\n--- High Return Rate ---');

  const highReturnAccount: Account = {
    ...account,
    returnRate: 0.15, // 15% return
  };

  const highReturnResult = calculateAccumulation([highReturnAccount], profile, usConfig);
  assert(highReturnResult.totalAtRetirement > account.balance, 'High return grows portfolio');

  console.log('\n--- Multiple Account Types ---');

  const mixedAccounts: Account[] = [
    { id: '1', name: 'Trad 401k', type: 'traditional_401k', balance: 100000, annualContribution: 0, contributionGrowthRate: 0, returnRate: 0 },
    { id: '2', name: 'Roth 401k', type: 'roth_401k', balance: 100000, annualContribution: 0, contributionGrowthRate: 0, returnRate: 0 },
    { id: '3', name: 'Trad IRA', type: 'traditional_ira', balance: 100000, annualContribution: 0, contributionGrowthRate: 0, returnRate: 0 },
    { id: '4', name: 'Roth IRA', type: 'roth_ira', balance: 100000, annualContribution: 0, contributionGrowthRate: 0, returnRate: 0 },
    { id: '5', name: 'Taxable', type: 'taxable', balance: 100000, annualContribution: 0, contributionGrowthRate: 0, returnRate: 0 },
    { id: '6', name: 'HSA', type: 'hsa', balance: 100000, annualContribution: 0, contributionGrowthRate: 0, returnRate: 0 },
  ];

  const mixedResult = calculateAccumulation(mixedAccounts, shortProfile, usConfig);

  assertApprox(mixedResult.totalAtRetirement, 600000, 0.01, 'Total of all accounts = $600,000');
  assertApprox(mixedResult.breakdownByGroup.traditional, 200000, 0.01, 'Traditional (trad 401k + IRA) = $200,000');
  assertApprox(mixedResult.breakdownByGroup.roth, 200000, 0.01, 'Roth (roth 401k + IRA) = $200,000');
  assertApprox(mixedResult.breakdownByGroup.taxable, 100000, 0.01, 'Taxable = $100,000');
  assertApprox(mixedResult.breakdownByGroup.hsa, 100000, 0.01, 'HSA = $100,000');
}

// =============================================================================
// CAPITAL GAINS TAX EDGE CASES
// =============================================================================

function testCapitalGainsEdgeCases(): void {
  section('CAPITAL GAINS TAX EDGE CASES');

  console.log('\n--- Capital gains with income below 0% bracket ---');

  // MFJ: 0% rate up to $102,100
  // With standard deduction of $33,200, ordinary income of $29,200 is below the
  // deduction, so taxable ordinary income = $0
  // All $50k of gains should be at 0%
  const cgTax1 = calculateCapitalGainsTax(50000, 29200, 'married_filing_jointly');
  assertApprox(cgTax1, 0, 0.01, '$50k gains with income below std deduction should be 0%');

  // Income at $50,000 means taxable = $16,800
  // Room in 0% bracket = $102,100 - $16,800 = $85,300
  // $50k gains all at 0%
  const cgTax2 = calculateCapitalGainsTax(50000, 50000, 'married_filing_jointly');
  assertApprox(cgTax2, 0, 0.01, '$50k gains with $50k income (all gains in 0% bracket)');

  console.log('\n--- Capital gains spanning multiple brackets ---');

  // Income of $120,000 (taxable = $86,800)
  // Room in 0% bracket = $102,100 - $86,800 = $15,300
  // $100k gains: $15,300 at 0%, $84,700 at 15%
  // Expected: $84,700 * 0.15 = $12,705.00
  const cgTax3 = calculateCapitalGainsTax(100000, 120000, 'married_filing_jointly');
  assertApprox(cgTax3, 12705.00, 0.01, '$100k gains with $120k income (spanning 0%/15%)');

  console.log('\n--- Capital gains at high income (20% bracket) ---');

  // Income of $620,000 (taxable = $586,800)
  // This is in the 15% bracket ($102,100 to $633,600)
  // Room in 15% = $633,600 - $586,800 = $46,800
  // $50k gains: $46,800 at 15%, $3,200 at 20%
  // Expected: $46,800 * 0.15 + $3,200 * 0.20 = $7,020 + $640 = $7,660.00
  const cgTax4 = calculateCapitalGainsTax(50000, 620000, 'married_filing_jointly');
  assertApprox(cgTax4, 7660.00, 0.01, '$50k gains with $620k income (spanning 15%/20%)');

  console.log('\n--- Single filer capital gains ---');

  // Single: 0% up to $51,050, 15% to $563,200, 20% above
  // Income $50k, taxable = $33,400
  // Room in 0% = $51,050 - $33,400 = $17,650
  // $30k gains: $17,650 at 0%, $12,350 at 15%
  // Expected: $12,350 * 0.15 = $1,852.50
  const cgTax5 = calculateCapitalGainsTax(30000, 50000, 'single');
  assertApprox(cgTax5, 1852.50, 0.01, '$30k gains with $50k income (single filer)');

  console.log('\n--- Zero capital gains ---');

  const cgTax6 = calculateCapitalGainsTax(0, 100000, 'married_filing_jointly');
  assertApprox(cgTax6, 0, 0.01, 'Zero capital gains = $0 tax');

  console.log('\n--- Edge case: income exactly at bracket boundary ---');

  // Income exactly at $102,100 + $33,200 = $135,300 (right at 0% cap gains max)
  // Any gains would be at 15%
  const cgTax7 = calculateCapitalGainsTax(10000, 135300, 'married_filing_jointly');
  assertApprox(cgTax7, 1500, 0.01, '$10k gains at exactly 0% bracket cap = $1,500 (15%)');
}

// =============================================================================
// WITHDRAWAL STRATEGY DETAILED TESTS
// =============================================================================

function testWithdrawalStrategyDetails(): void {
  section('WITHDRAWAL STRATEGY DETAILED TESTS');

  console.log('\n--- Tax bracket filling test ---');

  // Setup: Traditional account with enough to fill brackets
  // At retirement, should fill 12% bracket optimally
  const account: Account = {
    id: 'trad',
    name: 'Traditional',
    type: 'traditional_401k',
    balance: 500000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };

  const profile: Profile = {
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 66,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };

  const assumptions: Assumptions = {
    inflationRate: 0,
    safeWithdrawalRate: 0.04, // $20k needed
    retirementReturnRate: 0,
  };

  const accumulation = calculateAccumulation([account], profile, usConfig);
  const result = calculateWithdrawals([account], profile, assumptions, accumulation, usConfig);

  const year1 = result.yearlyWithdrawals[0];

  // Target spending is $20k (4% of $500k)
  // But the strategy should fill the 12% bracket
  // Standard deduction: $33,200
  // 12% bracket max: $104,050
  // Total optimal: $33,200 + $104,050 = $137,250
  // Since we only need $20k, withdrawal should be $20k (need-based, not bracket-filling beyond need)
  assertApprox(year1.totalWithdrawal, 20000, 1, 'Withdrawal matches target spending');

  console.log('\n--- Roth before taxable test ---');

  // Setup: Mix of Roth and Taxable, should use Roth first (after traditional bracket filling)
  const mixedAccounts: Account[] = [
    {
      id: 'trad',
      name: 'Traditional',
      type: 'traditional_401k',
      balance: 50000, // Small traditional
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0,
    },
    {
      id: 'roth',
      name: 'Roth',
      type: 'roth_ira',
      balance: 200000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0,
    },
    {
      id: 'taxable',
      name: 'Taxable',
      type: 'taxable',
      balance: 200000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0,
    },
  ];

  const mixedProfile: Profile = {
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 66,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };

  const mixedAssumptions: Assumptions = {
    inflationRate: 0,
    safeWithdrawalRate: 0.10, // 10% = $45k needed
    retirementReturnRate: 0,
  };

  const mixedAccum = calculateAccumulation(mixedAccounts, mixedProfile, usConfig);
  const mixedResult = calculateWithdrawals(mixedAccounts, mixedProfile, mixedAssumptions, mixedAccum, usConfig);

  const mixedYear1 = mixedResult.yearlyWithdrawals[0];

  // Strategy should:
  // 1. Fill 12% bracket with traditional (up to need or bracket, whichever less)
  // 2. Use Roth for remaining
  // 3. Only use taxable if needed
  assert(
    mixedYear1.withdrawals['roth'] > 0 || mixedYear1.withdrawals['trad'] >= 45000,
    'Uses Roth or enough traditional to meet needs'
  );

  console.log('\n--- HSA as last resort test ---');

  const hsaAccounts: Account[] = [
    {
      id: 'hsa',
      name: 'HSA',
      type: 'hsa',
      balance: 100000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0,
    },
    {
      id: 'roth',
      name: 'Roth',
      type: 'roth_ira',
      balance: 50000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0,
    },
  ];

  const hsaProfile: Profile = {
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 66,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };

  const hsaAssumptions: Assumptions = {
    inflationRate: 0,
    safeWithdrawalRate: 0.40, // 40% = $60k needed
    retirementReturnRate: 0,
  };

  const hsaAccum = calculateAccumulation(hsaAccounts, hsaProfile, usConfig);
  const hsaResult = calculateWithdrawals(hsaAccounts, hsaProfile, hsaAssumptions, hsaAccum, usConfig);

  const hsaYear1 = hsaResult.yearlyWithdrawals[0];

  // Should use all Roth ($50k) before touching HSA ($10k)
  assertApprox(hsaYear1.withdrawals['roth'], 50000, 1, 'Uses all Roth first');
  assertApprox(hsaYear1.withdrawals['hsa'], 10000, 1, 'HSA used only for remainder');
}

// =============================================================================
// COST BASIS TRACKING TESTS
// =============================================================================

function testCostBasisTracking(): void {
  section('COST BASIS TRACKING TESTS');

  console.log('\n--- Taxable account gains calculation ---');

  // Setup: Taxable account, verify gains are calculated correctly
  const taxableAccount: Account = {
    id: 'taxable',
    name: 'Taxable',
    type: 'taxable',
    balance: 100000, // No costBasis set: defaults to full balance (no unrealized gains)
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };

  const profile: Profile = {
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 66,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0,
  };

  const assumptions: Assumptions = {
    inflationRate: 0,
    safeWithdrawalRate: 0.10, // $10k withdrawal
    retirementReturnRate: 0,
  };

  const accumulation = calculateAccumulation([taxableAccount], profile, usConfig);
  const result = calculateWithdrawals([taxableAccount], profile, assumptions, accumulation, usConfig);

  const year1 = result.yearlyWithdrawals[0];

  // With no costBasis input and no growth, basis = full balance, so the
  // withdrawal has no gains and no tax.
  assertApprox(year1.federalTax, 0, 0.01, 'No gains (basis = balance) means no federal tax');

  console.log('\n--- Explicit cost basis drives the gains portion ---');

  // $5M balance, zero basis: everything withdrawn is gains. Compare with a
  // full-basis account: same withdrawal, zero gains. The zero-basis account
  // must pay more federal tax (capital gains above the 0% bracket).
  const zeroBasisAccount: Account = {
    ...taxableAccount,
    id: 'taxable',
    balance: 5000000,
    costBasis: 0,
  };
  const fullBasisAccount: Account = {
    ...taxableAccount,
    id: 'taxable',
    balance: 5000000,
    // costBasis unset: defaults to full balance
  };
  const bigAssumptions: Assumptions = {
    inflationRate: 0,
    safeWithdrawalRate: 0.10, // $500k/yr withdrawal
    retirementReturnRate: 0,
  };
  const zeroBasisResult = calculateWithdrawals(
    [zeroBasisAccount], profile, bigAssumptions,
    calculateAccumulation([zeroBasisAccount], profile, usConfig), usConfig
  );
  const fullBasisResult = calculateWithdrawals(
    [fullBasisAccount], profile, bigAssumptions,
    calculateAccumulation([fullBasisAccount], profile, usConfig), usConfig
  );
  const zeroBasisTax = zeroBasisResult.yearlyWithdrawals[0].federalTax;
  const fullBasisTax = fullBasisResult.yearlyWithdrawals[0].federalTax;
  assert(zeroBasisTax > 10000, `Zero-basis withdrawal is taxed as gains ($${zeroBasisTax.toFixed(0)})`);
  assertApprox(fullBasisTax, 0, 0.01, 'Full-basis withdrawal has no gains and no tax');

  // Exact check: a basis of 0 means 100% gains (not an "unknown" 50%).
  // Single, 65 in 2026, $100k withdrawal, all gains. Deductions: $16,600
  // standard + $2,100 at 65 + the senior deduction, $6,000 - 6% x ($100,000 -
  // $75,000) = $4,500. Taxable = $100,000 - $23,200 = $76,800;
  // ($76,800 - $51,050) @ 15% = $3,862.50
  const singleProfile: Profile = { ...profile, filingStatus: 'single' };
  const zeroBasisSmall: Account = { ...taxableAccount, balance: 1000000, costBasis: 0 };
  const zeroBasisSmallResult = calculateWithdrawals(
    [zeroBasisSmall], singleProfile, { ...assumptions, safeWithdrawalRate: 0.10 },
    calculateAccumulation([zeroBasisSmall], singleProfile, usConfig), usConfig
  );
  assertApprox(zeroBasisSmallResult.yearlyWithdrawals[0].federalTax, 3862.50, 0.01,
    'Zero basis: entire $100k withdrawal is taxed as gains');

  console.log('\n--- Early-access fallback uses pre-withdrawal gain ratio ---');

  // Taxable account not available until 70, so the whole $100k is drawn in
  // the step 7 early-access fallback. Basis $20k -> 80% gains = $80k.
  // Single at 65: deductions $16,600 + $2,100 + ($6,000 - 6% x $5,000) =
  // $24,400; ($55,600 - $51,050) @ 15% = $682.50
  const lockedTaxable: Account = {
    ...taxableAccount,
    balance: 100000,
    costBasis: 20000,
    withdrawalRules: { startAge: 70 },
  };
  const lockedResult = calculateWithdrawals(
    [lockedTaxable], singleProfile, { ...assumptions, safeWithdrawalRate: 1.0 },
    calculateAccumulation([lockedTaxable], singleProfile, usConfig), usConfig
  );
  assertApprox(lockedResult.yearlyWithdrawals[0].totalWithdrawal, 100000, 0.01,
    'Locked taxable account fully drawn via early-access fallback');
  assertApprox(lockedResult.yearlyWithdrawals[0].federalTax, 682.50, 0.01,
    'Early-access full drawdown taxes 80% of it as gains (ratio read before balance drops)');

  console.log('\n--- Contributions add to basis during accumulation ---');

  // $100k start (basis $40k), $10k/yr contribution for 2 years, no growth:
  // basis at retirement = $40k + $10k + $10k = $60k; balance = $120k
  const contributingAccount: Account = {
    id: 'taxable',
    name: 'Taxable',
    type: 'taxable',
    balance: 100000,
    costBasis: 40000,
    annualContribution: 10000,
    contributionGrowthRate: 0,
    returnRate: 0,
  };
  const accumProfile: Profile = {
    currentAge: 63,
    retirementAge: 65,
    lifeExpectancy: 66,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0,
  };
  const contribAccum = calculateAccumulation([contributingAccount], accumProfile, usConfig);
  assertApprox(contribAccum.finalBalances['taxable'], 120000, 0.01, 'Balance = $120k after 2 years of contributions');
  assertApprox(contribAccum.finalCostBasis?.['taxable'] ?? -1, 60000, 0.01, 'Basis = starting basis + contributions = $60k');

  console.log('\n--- Basis survives a market fall before retirement ---');

  // $1M that cost $1M halves in the last working year and doubles back in the
  // first year of retirement (growth factors, as in risk modeling). Selling at
  // what was paid is no gain, so no tax is due in any year.
  const crashAccount: Account = { ...taxableAccount, balance: 1000000, costBasis: 1000000 };
  const crashProfile: Profile = {
    ...profile, currentAge: 64, retirementAge: 65, lifeExpectancy: 67, stateTaxRate: 0.05,
  };
  const crashAssumptions: Assumptions = {
    inflationRate: 0, safeWithdrawalRate: 0.04, retirementReturnRate: 0,
    spendingMode: 'amount', annualSpending: 200000,
  };
  const crashFactors = [0.5, 2, 1, 1];
  const crashResult = calculateWithdrawals(
    [crashAccount], crashProfile, crashAssumptions,
    calculateAccumulation([crashAccount], crashProfile, usConfig, crashFactors),
    usConfig, [], crashFactors
  );
  assertApprox(crashResult.lifetimeTaxesPaid, 0, 0.01, 'Recovering to what was paid is not a taxable gain');

  console.log('\n--- Cost basis depletion over time ---');

  // Multi-year test to ensure cost basis is tracked correctly
  const longProfile: Profile = {
    ...profile,
    lifeExpectancy: 70, // 5 years
  };

  const longAssumptions: Assumptions = {
    inflationRate: 0,
    safeWithdrawalRate: 0.20, // High withdrawal rate
    retirementReturnRate: 0,
  };

  const longAccum = calculateAccumulation([taxableAccount], longProfile, usConfig);
  const longResult = calculateWithdrawals([taxableAccount], longProfile, longAssumptions, longAccum, usConfig);

  // Verify withdrawals continue until depleted
  let totalWithdrawn = 0;
  for (const year of longResult.yearlyWithdrawals) {
    totalWithdrawn += year.withdrawals['taxable'] || 0;
  }

  assert(totalWithdrawn <= 100000, `Total withdrawn ($${totalWithdrawn.toFixed(0)}) <= initial balance`);
}

// =============================================================================
// RMD INTERACTION TESTS
// =============================================================================

function testRMDInteractions(): void {
  section('RMD INTERACTION TESTS');

  console.log('\n--- RMD forces withdrawal above target ---');

  // Large traditional balance at age 73 should force RMD even if SWR is low
  const largeTraditional: Account = {
    id: 'trad',
    name: 'Traditional',
    type: 'traditional_401k',
    balance: 2000000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };

  const profile: Profile = {
    currentAge: 73,
    retirementAge: 73,
    lifeExpectancy: 75,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };

  const assumptions: Assumptions = {
    inflationRate: 0,
    safeWithdrawalRate: 0.02, // Only 2% = $40k
    retirementReturnRate: 0,
  };

  const accumulation = calculateAccumulation([largeTraditional], profile, usConfig);
  const result = calculateWithdrawals([largeTraditional], profile, assumptions, accumulation, usConfig);

  const year73 = result.yearlyWithdrawals[0];

  // RMD at 73 with $2M = $2M / 26.5 = $75,471.70
  // Target spending = $40k
  // RMD should force withdrawal of ~$75,472
  assertApprox(year73.rmdAmount, 75471.70, 1, 'RMD calculated correctly for $2M at age 73');
  assert(
    year73.totalWithdrawal >= year73.rmdAmount - 1,
    `Withdrawal ($${year73.totalWithdrawal.toFixed(0)}) >= RMD ($${year73.rmdAmount.toFixed(0)})`
  );

  console.log('\n--- RMD with mixed account types ---');

  // Traditional + Roth, RMD only applies to traditional
  const mixedAccounts: Account[] = [
    {
      id: 'trad',
      name: 'Traditional',
      type: 'traditional_401k',
      balance: 1000000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0,
    },
    {
      id: 'roth',
      name: 'Roth',
      type: 'roth_ira',
      balance: 1000000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0,
    },
  ];

  const mixedResult = calculateWithdrawals(mixedAccounts, profile, assumptions, calculateAccumulation(mixedAccounts, profile, usConfig), usConfig);

  const mixedYear73 = mixedResult.yearlyWithdrawals[0];

  // RMD only on $1M traditional = $1M / 26.5 = $37,735.85
  assertApprox(mixedYear73.rmdAmount, 37735.85, 1, 'RMD only on traditional balance');

  console.log('\n--- RMD start age depends on birth year (SECURE 2.0) ---');

  // A retiree currently in their 40s was born after 1960, so RMDs start at
  // 75, not 73. (Birth year is derived from current age.)
  const currentYear = new Date().getFullYear();
  const youngRetireeAge = 45; // Born ~currentYear - 45, well after 1960
  assert(currentYear - youngRetireeAge >= 1960, 'Test precondition: 45-year-old is born 1960+');

  const youngProfile: Profile = {
    currentAge: youngRetireeAge,
    retirementAge: 70,
    lifeExpectancy: 80,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };
  const youngAssumptions: Assumptions = {
    inflationRate: 0,
    safeWithdrawalRate: 0.01, // Low SWR so any forced withdrawal is RMD-driven
    retirementReturnRate: 0,
  };
  const youngAccum = calculateAccumulation([largeTraditional], youngProfile, usConfig);
  const youngResult = calculateWithdrawals([largeTraditional], youngProfile, youngAssumptions, youngAccum, usConfig);

  const at73 = youngResult.yearlyWithdrawals.find(y => y.age === 73);
  const at74 = youngResult.yearlyWithdrawals.find(y => y.age === 74);
  const at75 = youngResult.yearlyWithdrawals.find(y => y.age === 75);
  if (at73 && at74 && at75) {
    assertApprox(at73.rmdAmount, 0, 0.01, 'No RMD at 73 for someone born 1960+');
    assertApprox(at74.rmdAmount, 0, 0.01, 'No RMD at 74 for someone born 1960+');
    assert(at75.rmdAmount > 0, `RMD starts at 75 for someone born 1960+ ($${at75.rmdAmount.toFixed(0)})`);
    // Divisor at 75 is 24.6 from the Uniform Lifetime Table
    const expectedRMD75 = at75.rmdAmount;
    const balanceAt75 = youngResult.yearlyWithdrawals.find(y => y.age === 74)!.totalRemainingBalance;
    assertApprox(expectedRMD75, balanceAt75 / 24.6, 1, 'RMD at 75 uses the age-75 divisor (24.6)');
  } else {
    assert(false, 'Missing withdrawal rows for ages 73-75');
  }
}

// =============================================================================
// INFLATION CONSISTENCY TESTS
// =============================================================================

function testInflationConsistency(): void {
  section('INFLATION CONSISTENCY TESTS');

  console.log('\n--- Target spending grows with inflation ---');

  const account: Account = {
    id: 'trad',
    name: 'Traditional',
    type: 'traditional_401k',
    balance: 1000000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };

  const profile: Profile = {
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 70,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };

  const assumptions: Assumptions = {
    inflationRate: 0.03,
    safeWithdrawalRate: 0.04,
    retirementReturnRate: 0,
  };

  const accumulation = calculateAccumulation([account], profile, usConfig);
  const result = calculateWithdrawals([account], profile, assumptions, accumulation, usConfig);

  // Year 1: $40k target
  // Year 2: $40k * 1.03 = $41,200
  // Year 3: $41,200 * 1.03 = $42,436
  const year1 = result.yearlyWithdrawals[0];
  const year2 = result.yearlyWithdrawals[1];
  const year3 = result.yearlyWithdrawals[2];

  assertApprox(year1.targetSpending, 40000, 1, 'Year 1 target = $40,000');
  assertApprox(year2.targetSpending, 41200, 1, 'Year 2 target = $41,200 (3% inflation)');
  assertApprox(year3.targetSpending, 42436, 1, 'Year 3 target = $42,436 (compound inflation)');

  console.log('\n--- Social Security inflated correctly ---');

  const ssProfile: Profile = {
    currentAge: 60,
    retirementAge: 65,
    lifeExpectancy: 70,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
    socialSecurityBenefit: 30000,
    socialSecurityStartAge: 67,
  };

  const ssAccum = calculateAccumulation([account], ssProfile, usConfig);
  const ssResult = calculateWithdrawals([account], ssProfile, assumptions, ssAccum, usConfig);

  // SS starts at age 67
  // Years from current age (60) to 67 = 7 years
  // $30,000 * 1.03^7 = $36,878.33
  const age67 = ssResult.yearlyWithdrawals.find(y => y.age === 67);

  if (age67) {
    const expectedSS = 30000 * Math.pow(1.03, 7);
    assertApprox(age67.governmentBenefitIncome, expectedSS, 1, 'SS inflated from current age to start age');
  }
}

// =============================================================================
// PORTFOLIO DEPLETION TESTS
// =============================================================================

function testPortfolioDepletion(): void {
  section('PORTFOLIO DEPLETION TESTS');

  console.log('\n--- Portfolio depletion detection ---');

  const smallAccount: Account = {
    id: 'small',
    name: 'Small Account',
    type: 'traditional_401k',
    balance: 50000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };

  const profile: Profile = {
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 80,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };

  const assumptions: Assumptions = {
    inflationRate: 0.03,
    safeWithdrawalRate: 0.10, // High 10% rate = $5k/year
    retirementReturnRate: 0, // No growth
  };

  const accumulation = calculateAccumulation([smallAccount], profile, usConfig);
  const result = calculateWithdrawals([smallAccount], profile, assumptions, accumulation, usConfig);

  // $50k at 10% = $5k/year, plus 3% inflation
  // Year 1: $5,000
  // Year 2: $5,150
  // ...should deplete within ~9 years
  assert(
    result.portfolioDepletionAge !== null && result.portfolioDepletionAge < 80,
    `Portfolio depletes at age ${result.portfolioDepletionAge} (before life expectancy)`
  );

  // The reported depletion age is the first year with an unmet spending
  // need — the year the money actually ran short, not the year after.
  const firstShortfallYear = result.yearlyWithdrawals.find(y => y.spendingShortfall > 0);
  assert(firstShortfallYear !== undefined, 'A shortfall year is recorded for a depleting portfolio');
  if (firstShortfallYear) {
    assertApprox(
      firstShortfallYear.age,
      result.portfolioDepletionAge ?? -1,
      0.01,
      'Depletion age equals the first year with a spending shortfall'
    );
  }

  console.log('\n--- Sustainable portfolio (no depletion) ---');

  const largeAccount: Account = {
    ...smallAccount,
    balance: 2000000,
  };

  const sustainableAssumptions: Assumptions = {
    inflationRate: 0.03,
    safeWithdrawalRate: 0.04, // Conservative 4%
    retirementReturnRate: 0.05, // 5% returns beat inflation
  };

  const largeAccum = calculateAccumulation([largeAccount], profile, usConfig);
  const largeResult = calculateWithdrawals([largeAccount], profile, sustainableAssumptions, largeAccum, usConfig);

  assert(
    largeResult.portfolioDepletionAge === null,
    'Large portfolio with good returns does not deplete'
  );
}

// =============================================================================
// TOTAL FEDERAL TAX INTEGRATION TESTS
// =============================================================================

function testTotalFederalTaxIntegration(): void {
  section('TOTAL FEDERAL TAX INTEGRATION');

  console.log('\n--- Combined ordinary income and capital gains ---');

  // MFJ: std deduction $33,200
  // $50k ordinary income -> taxable = $16,800 -> tax = $1,680 (10% bracket)
  // Capital gains: $50k stacks on top
  // Income base = $16,800, gains start here
  // 0% bracket goes to $102,100, so $85,300 at 0%
  // All $50k gains at 0%
  // Total = $1,680 + $0 = $1,680
  const tax1 = calculateTotalFederalTax(50000, 50000, 'married_filing_jointly');
  assertApprox(tax1, 1680, 0.01, 'Ordinary $50k + Cap gains $50k (gains in 0% bracket)');

  console.log('\n--- High income scenario ---');

  // $200k ordinary income -> taxable = $166,800
  // Tax: $25,600 @ 10% = $2,560
  //      $78,450 @ 12% = $9,414
  //      $62,750 @ 22% = $13,805
  // Total ordinary tax = $25,779
  // Capital gains $100k starts at $166,800
  // 0% bracket ends at $102,100 (already passed)
  // All $100k at 15% = $15,000
  // Total = $25,779 + $15,000 = $40,779
  const tax2 = calculateTotalFederalTax(200000, 100000, 'married_filing_jointly');
  assertApprox(tax2, 40779, 1, 'Ordinary $200k + Cap gains $100k');

  console.log('\n--- Only capital gains (no ordinary income) ---');

  // $0 ordinary income, $100k capital gains (MFJ)
  // The unused $33,200 standard deduction offsets gains first (IRS Qualified
  // Dividends and Capital Gain Tax Worksheet, line 1 = taxable income):
  // taxable income = $100,000 - $33,200 = $66,800, all under the $102,100
  // 0% threshold -> $0
  const tax3 = calculateTotalFederalTax(0, 100000, 'married_filing_jointly');
  assertApprox(tax3, 0, 0.01, 'Only $100k capital gains, no ordinary income (std deduction offsets gains)');

  // Single, $0 ordinary, $60k gains: taxable income = $60,000 - $16,600 =
  // $43,400, all under the $51,050 0% threshold -> $0
  const tax3b = calculateTotalFederalTax(0, 60000, 'single');
  assertApprox(tax3b, 0, 0.01, 'Single: $60k gains only, unused std deduction keeps all gains at 0%');

  // Single, $0 ordinary, $100k gains: taxable = $83,400
  // $51,050 at 0%, $32,350 at 15% = $4,852.50
  const tax3c = calculateTotalFederalTax(0, 100000, 'single');
  assertApprox(tax3c, 4852.50, 0.01, 'Single: $100k gains only, gains above 0% threshold at 15%');

  // Single, $10k ordinary (below the $16,600 deduction), $60k gains:
  // $6,600 of deduction is left for gains -> taxable gains $53,400 from $0
  // $51,050 at 0%, $2,350 at 15% = $352.50
  const tax3d = calculateTotalFederalTax(10000, 60000, 'single');
  assertApprox(tax3d, 352.50, 0.01, 'Single: leftover std deduction after ordinary income offsets gains');

  console.log('\n--- Standard deduction covers all ordinary ---');

  // $29,200 ordinary (below the $33,200 std deduction), $50k gains
  // Taxable ordinary = $0
  // All gains at 0% (under $102,100 threshold)
  const tax4 = calculateTotalFederalTax(29200, 50000, 'married_filing_jointly');
  assertApprox(tax4, 0, 0.01, 'Ordinary below std deduction, gains in 0% bracket');
}

// =============================================================================
// CANADIAN CALCULATION TESTS
// =============================================================================

const caConfig = getCountryConfig('CA');

function testCanadianCalculations(): void {
  section('CANADIAN CALCULATIONS');

  const caProfile: Profile = {
    country: 'CA',
    currentAge: 30,
    retirementAge: 31,
    lifeExpectancy: 90,
    region: 'ON',
  };

  console.log('\n--- Canadian Federal Tax Brackets ---');

  // Canadian federal tax on $50,000 income
  // The basic personal amount ($16,879) is a non-refundable credit at the
  // lowest rate (14%), not a deduction: credit = $16,879 * 0.14 = $2,363.06
  // $50,000 * 0.14 = $7,000.00 - $2,363.06 = $4,636.94
  // (Below the first bracket top both methods agree.)
  const caTax1 = caConfig.calculateYearlyTaxes(50000, 0, caProfile).federalTax;
  assertApprox(caTax1, 4636.94, 0.01, 'CA federal tax on $50k');

  // $100,000: $60,044 @ 14% = $8,406.16; $39,956 @ 20.5% = $8,190.98
  // $16,597.14 - $2,363.06 credit = $14,234.08
  // (Deducting the BPA from income would wrongly give $13,136.95.)
  const caTax100k = caConfig.calculateYearlyTaxes(100000, 0, caProfile).federalTax;
  assertApprox(caTax100k, 14234.08, 0.01, 'CA federal tax on $100k applies BPA as a 14% credit');

  // Credit is non-refundable: $10k income -> $1,400 tax - $2,303.28 -> $0
  const caTaxLow = caConfig.calculateYearlyTaxes(10000, 0, caProfile);
  assertApprox(caTaxLow.federalTax, 0, 0.01, 'CA federal BPA credit cannot make tax negative');
  assertApprox(caTaxLow.regionalTax, 0, 0.01, 'CA provincial BPA credit cannot make tax negative');

  // Higher income bracket test
  const caTax2 = caConfig.calculateYearlyTaxes(100000, 0, caProfile).federalTax;
  assert(caTax2 > caTax1, `CA federal tax on $100k (${caTax2.toFixed(0)}) > $50k (${caTax1.toFixed(0)})`);

  console.log('\n--- Canadian Account Type Recognition ---');

  // Test traditional account recognition
  assert(caConfig.isTraditionalAccount('rrsp'), 'RRSP is recognized as traditional');
  assert(caConfig.isTraditionalAccount('rrif'), 'RRIF is recognized as traditional');
  assert(caConfig.isTraditionalAccount('lira'), 'LIRA is recognized as traditional');
  assert(caConfig.isTraditionalAccount('lif'), 'LIF is recognized as traditional');
  assert(caConfig.isTraditionalAccount('fhsa'), 'FHSA is recognized as traditional (transfers to RRSP if unused)');
  assert(!caConfig.isTraditionalAccount('tfsa'), 'TFSA is NOT traditional');
  assert(!caConfig.isTraditionalAccount('non_registered'), 'Non-registered is NOT traditional');

  console.log('\n--- Canadian RRIF Minimum Withdrawals ---');

  // CRA: a minimum is due every year AFTER the year the RRIF is set up,
  // at the prescribed factor for age at the beginning of the year. With
  // an RRSP converting at 71, nothing is due at 71 and the first minimum is
  // at 72 using the age-71 factor (5.28%).
  const rrspMin71 = caConfig.getMinimumWithdrawal(71, 100000, 'rrsp');
  assertApprox(rrspMin71, 0, 0.01, 'No minimum in the RRSP conversion year (71)');

  const rrifMin72 = caConfig.getMinimumWithdrawal(72, 100000, 'rrif');
  assertApprox(rrifMin72, 5280, 0.01, 'RRIF min in year turning 72 = 5.28% (age 71 on Jan 1)');

  // Year turning 80 -> age 79 on Jan 1 -> 6.58%
  const rrifMin80 = caConfig.getMinimumWithdrawal(80, 100000, 'rrif');
  assertApprox(rrifMin80, 6580, 0.01, 'RRIF min in year turning 80 = 6.58% (age 79 on Jan 1)');

  // Year turning 96 -> age 95 on Jan 1 -> 20%
  const rrifMin96 = caConfig.getMinimumWithdrawal(96, 100000, 'rrif');
  assertApprox(rrifMin96, 20000, 0.01, 'RRIF min in year turning 96 = 20% (age 95+ on Jan 1)');

  // Employer RRSP (the default Canadian account) and FHSA (modeled as
  // transferred to an RRSP) follow the same minimums.
  const employerRrspMin75 = caConfig.getMinimumWithdrawal(75, 100000, 'employer_rrsp');
  assertApprox(employerRrspMin75, 5670, 0.01, 'Employer RRSP min in year turning 75 = 5.67%');
  const fhsaMin75 = caConfig.getMinimumWithdrawal(75, 100000, 'fhsa');
  assertApprox(fhsaMin75, 5670, 0.01, 'FHSA min in year turning 75 = 5.67%');

  // End to end: an employer RRSP (the default Canadian account) has no
  // forced minimum in the year turning 71 and one in the year turning 72.
  const employerRrsp: Account = {
    id: 'grsp', name: 'Employer RRSP', type: 'employer_rrsp', balance: 500000,
    annualContribution: 0, contributionGrowthRate: 0, returnRate: 0,
  };
  const rrifTimingProfile: Profile = {
    country: 'CA', currentAge: 71, retirementAge: 71, lifeExpectancy: 73, region: 'ON',
    socialSecurityBenefit: 0, secondaryBenefitAmount: 0,
  };
  const rrifTiming = calculateWithdrawals(
    [employerRrsp], rrifTimingProfile,
    { inflationRate: 0, safeWithdrawalRate: 0.01, retirementReturnRate: 0 },
    calculateAccumulation([employerRrsp], rrifTimingProfile, caConfig), caConfig, []
  );
  const timing71 = rrifTiming.yearlyWithdrawals.find(y => y.age === 71);
  const timing72 = rrifTiming.yearlyWithdrawals.find(y => y.age === 72);
  assertApprox(timing71?.rmdAmount ?? -1, 0, 0.01, 'Engine: no employer RRSP minimum at 71');
  const balanceStart72 = timing71?.remainingBalances['grsp'] ?? 0;
  assertApprox(timing72?.rmdAmount ?? -1, balanceStart72 * 0.0528, 0.01,
    'Engine: employer RRSP minimum at 72 = 5.28% of start-of-year balance');

  // No minimum before 71 for RRSP
  const rrspMin65 = caConfig.getMinimumWithdrawal(65, 100000, 'rrsp');
  assertApprox(rrspMin65, 0, 0.01, 'No RRSP minimum at age 65');

  console.log('\n--- Canadian Accumulation with RRSP ---');

  const rrspAccount: Account = {
    id: 'rrsp1',
    name: 'RRSP',
    type: 'rrsp',
    balance: 100000,
    annualContribution: 10000,
    contributionGrowthRate: 0,
    returnRate: 0.07,
  };

  const caResult = calculateAccumulation([rrspAccount], { ...caProfile, retirementAge: 31 }, caConfig);

  // After 1 year at 7%: $100,000 * 1.07 + $10,000 = $117,000
  assertApprox(caResult.totalAtRetirement, 117000, 0.01, 'CA RRSP growth calculation');

  console.log('\n--- Canadian Account Groupings ---');

  const caGroups = caConfig.getAccountGroupings();
  assert(caGroups.length > 0, 'CA has account groupings defined');

  const rrifGroup = caGroups.find(g => g.accountTypes.includes('rrif'));
  assert(rrifGroup !== undefined, 'RRIF has a grouping');

  console.log('\n--- Government Benefit Taxable Rate ---');

  // CPP/OAS are fully taxable in Canada; US Social Security is 85% taxable
  assertApprox(caConfig.getGovernmentBenefitTaxableRate(), 1.0, 0.0001, 'CA government benefits are 100% taxable');
  assertApprox(usConfig.getGovernmentBenefitTaxableRate(), 0.85, 0.0001, 'US Social Security is 85% taxable');

  console.log('\n--- Low Tax Bracket Fill Target ---');

  // CA target = top of the first (14%) federal bracket. The BPA is a credit,
  // so it does not push the bracket boundary out.
  assertApprox(caConfig.getLowBracketFillTarget(), 60044, 0.01, 'CA bracket-fill target = top of 14% federal bracket');

  // US targets: standard deduction + top of 12% bracket
  assertApprox(usConfig.getLowBracketFillTarget('married_filing_jointly'), 137250, 0.01, 'US MFJ bracket-fill target = $33,200 + $104,050');
  assertApprox(usConfig.getLowBracketFillTarget('single'), 68625, 0.01, 'US single bracket-fill target = $16,600 + $52,025');

  console.log('\n--- Canadian Capital Gains Stacking ---');

  // Ordinary income $60,000 + capital gains $20,000 (50% inclusion = $10,000 taxable)
  // Taxable income = $70,000 (ON)
  // Federal: $60,044 @ 14% = $8,406.16; $9,956 @ 20.5% = $2,040.98
  //          $10,447.14 - BPA credit ($16,879 * 14% = $2,363.06) = $8,084.08
  // Ontario: $55,023 @ 5.05% = $2,778.66; $14,977 @ 9.15% = $1,370.40
  //          $4,149.06 - BPA credit ($13,261 * 5.05% = $669.68) = $3,479.38
  //          + Ontario Health Premium on $70,000 ($600) = $4,079.38
  const caGainsTaxes = caConfig.calculateYearlyTaxes(60000, 20000, caProfile);
  assertApprox(caGainsTaxes.federalTax, 8084.08, 0.01, 'CA federal tax on $60k ordinary + $20k gains (50% inclusion)');
  assertApprox(caGainsTaxes.regionalTax, 4079.38, 0.01, 'CA Ontario tax on $60k ordinary + $20k gains (50% inclusion)');

  console.log('\n--- OAS Clawback ---');

  // High income: large RRIF balance forces big mandatory withdrawals,
  // pushing net income well above the OAS clawback threshold. Starts at 72,
  // the first RRIF minimum year (5.28% of $2M = $105,600).
  // The following year's OAS should be reduced (clawed back).
  const highIncomeAccount: Account = {
    id: 'rrif-high',
    name: 'RRIF',
    type: 'rrif',
    balance: 2000000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };

  const highIncomeProfile: Profile = {
    country: 'CA',
    currentAge: 72,
    retirementAge: 72,
    lifeExpectancy: 76,
    region: 'ON',
    socialSecurityBenefit: 0,
    socialSecurityStartAge: 65,
    secondaryBenefitStartAge: 65,
    secondaryBenefitAmount: OAS_MAX_MONTHLY * 12,
  };

  const noInflationAssumptions: Assumptions = {
    inflationRate: 0,
    safeWithdrawalRate: 0.04,
    retirementReturnRate: 0,
  };

  const highIncomeAccum = calculateAccumulation([highIncomeAccount], highIncomeProfile, caConfig);
  const highIncomeResult = calculateWithdrawals([highIncomeAccount], highIncomeProfile, noInflationAssumptions, highIncomeAccum, caConfig);

  const fullOASAmount = OAS_MAX_MONTHLY * 12;
  const firstYearGrossIncome = highIncomeResult.yearlyWithdrawals[0].grossIncome;
  assert(firstYearGrossIncome > OAS_CLAWBACK_THRESHOLD, 'High-income retiree exceeds OAS clawback threshold');

  const secondYearBenefit = highIncomeResult.yearlyWithdrawals[1].governmentBenefitIncome;
  assert(secondYearBenefit < fullOASAmount, `OAS is clawed back for high-income retiree (got $${secondYearBenefit.toFixed(2)}, full amount $${fullOASAmount.toFixed(2)})`);

  // Low income: small RRIF balance keeps net income below the clawback
  // threshold, so OAS should remain at its full amount every year.
  const lowIncomeAccount: Account = {
    id: 'rrif-low',
    name: 'RRIF',
    type: 'rrif',
    balance: 50000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };

  const lowIncomeProfile: Profile = {
    ...highIncomeProfile,
  };

  const lowIncomeAccum = calculateAccumulation([lowIncomeAccount], lowIncomeProfile, caConfig);
  const lowIncomeResult = calculateWithdrawals([lowIncomeAccount], lowIncomeProfile, noInflationAssumptions, lowIncomeAccum, caConfig);

  const lowIncomeFirstYearGrossIncome = lowIncomeResult.yearlyWithdrawals[0].grossIncome;
  assert(lowIncomeFirstYearGrossIncome < OAS_CLAWBACK_THRESHOLD, 'Low-income retiree stays under OAS clawback threshold');

  const lowIncomeSecondYearBenefit = lowIncomeResult.yearlyWithdrawals[1].governmentBenefitIncome;
  assertApprox(lowIncomeSecondYearBenefit, fullOASAmount, 0.01, 'OAS is untouched for low-income retiree');

  console.log('\n--- OAS clawback formula ---');

  // Recovery tax = 15% of income over the threshold, capped at the OAS
  // received. A pension deferred to 70 (+36%) is larger, so it is NOT
  // fully clawed back at the fixed 65-74 elimination point.
  const deferredOAS = OAS_MAX_MONTHLY * 12 * 1.36; // $12,114.50
  const excess = 160000 - OAS_CLAWBACK_THRESHOLD;
  assertApprox(calculateOASClawback(160000, deferredOAS), excess * 0.15, 0.01,
    'Deferred OAS at $160k: clawback = 15% of excess, not the full pension');
  assertApprox(calculateOASClawback(250000, deferredOAS), deferredOAS, 0.01,
    'Clawback is capped at the OAS received');
  assertApprox(calculateOASClawback(OAS_CLAWBACK_THRESHOLD, deferredOAS), 0, 0.01,
    'No clawback at the threshold');

  console.log('\n--- OAS amount of 0 means no OAS ---');

  const noOASProfile: Profile = {
    country: 'CA', currentAge: 70, retirementAge: 65, lifeExpectancy: 90, region: 'ON',
    socialSecurityBenefit: 0, secondaryBenefitStartAge: 65, secondaryBenefitAmount: 0,
  };
  const noOAS = calculateCanadianRetirementBenefits(noOASProfile, 70, 0);
  assertApprox(noOAS.reduce((sum, b) => sum + b.annualAmount, 0), 0, 0.01,
    'Entering $0 OAS yields no OAS (not the maximum)');
  const unsetOAS = calculateCanadianRetirementBenefits(
    { ...noOASProfile, secondaryBenefitAmount: undefined }, 65, 0
  );
  assertApprox(unsetOAS.reduce((sum, b) => sum + b.annualAmount, 0), OAS_MAX_MONTHLY * 12, 0.01,
    'Unset OAS amount falls back to the maximum');

  console.log('\n--- FHSA Drawdown (Stranded Account Regression) ---');

  // FHSA is treated as a traditional/registered account: with no other
  // income, it should be drawn down to fill the low tax bracket and meet
  // spending needs, just like an RRSP.
  const fhsaAccount: Account = {
    id: 'fhsa1',
    name: 'FHSA',
    type: 'fhsa',
    balance: 40000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };

  const fhsaProfile: Profile = {
    country: 'CA',
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 75,
    region: 'ON',
    socialSecurityBenefit: 0,
    socialSecurityStartAge: 70,
    secondaryBenefitStartAge: 70,
    secondaryBenefitAmount: 0,
  };

  const fhsaAccum = calculateAccumulation([fhsaAccount], fhsaProfile, caConfig);
  const fhsaResult = calculateWithdrawals([fhsaAccount], fhsaProfile, noInflationAssumptions, fhsaAccum, caConfig);

  const fhsaFirstYearWithdrawal = fhsaResult.yearlyWithdrawals[0].withdrawals['fhsa1'] || 0;
  assert(fhsaFirstYearWithdrawal > 0, `FHSA is withdrawn from when needed (got $${fhsaFirstYearWithdrawal.toFixed(2)})`);

  const fhsaFinalBalance = fhsaResult.yearlyWithdrawals[fhsaResult.yearlyWithdrawals.length - 1].remainingBalances['fhsa1'];
  assert(fhsaFinalBalance < 40000, `FHSA balance is drawn down over retirement (started $40,000, ended $${fhsaFinalBalance.toFixed(2)})`);
}

// =============================================================================
// CANADA PROVINCIAL FIDELITY TESTS
// =============================================================================

function testCanadaProvincialFidelity(): void {
  section('CANADA PROVINCIAL FIDELITY (ON SURTAX, QC ABATEMENT, LIF)');

  console.log('\n--- Ontario surtax ---');

  const onProfile: Profile = {
    country: 'CA', currentAge: 65, retirementAge: 65, lifeExpectancy: 90, region: 'ON',
  };

  // $150k ordinary income in Ontario:
  // Brackets: $55,023 @ 5.05% + $55,026 @ 9.15% + $39,951 @ 11.16% = $12,272.07
  // Less BPA credit $13,261 @ 5.05% = $669.68 -> basic ON tax $11,602.39
  // Surtax (on tax after credits): 20% x ($11,602.39 - $5,940)
  //   + 36% x ($11,602.39 - $7,603) = $1,132.48 + $1,439.78 = $2,572.26
  // Income tax = $14,174.65, plus the health premium on $150,000 ($750)
  const onHigh = caConfig.calculateYearlyTaxes(150000, 0, onProfile);
  assertApprox(onHigh.regionalTax, 14924.65, 0.5, 'ON provincial tax on $150k includes the surtax');

  // $70k income: basic ON tax ($3,479.38) is below the first surtax
  // threshold, so no surtax applies. The health premium on $70,000 is $600.
  const onLow = caConfig.calculateYearlyTaxes(70000, 0, onProfile);
  assertApprox(onLow.regionalTax, 4079.38, 0.5, 'ON provincial tax below surtax thresholds has no surtax');

  console.log('\n--- Quebec federal abatement ---');

  const qcProfile: Profile = { ...onProfile, region: 'QC' };
  const onFederal = caConfig.calculateYearlyTaxes(100000, 0, onProfile).federalTax;
  const qcFederal = caConfig.calculateYearlyTaxes(100000, 0, qcProfile).federalTax;
  assertApprox(qcFederal, onFederal * 0.835, 0.01, 'QC federal tax is reduced by the 16.5% abatement');

  console.log('\n--- LIF/LIRA minimum withdrawals ---');

  const lifMin72 = caConfig.getMinimumWithdrawal(72, 100000, 'lif');
  assertApprox(lifMin72, 5280, 0.01, 'LIF minimum in year turning 72 = 5.28% of $100k');

  const liraMin75 = caConfig.getMinimumWithdrawal(75, 100000, 'lira');
  assertApprox(liraMin75, 5670, 0.01, 'LIRA minimum in year turning 75 = 5.67% (modeled as converted to LIF)');

  const liraMin71 = caConfig.getMinimumWithdrawal(71, 100000, 'lira');
  assertApprox(liraMin71, 0, 0.01, 'No minimum in the LIRA conversion year (71)');

  const tfsaMin = caConfig.getMinimumWithdrawal(75, 100000, 'tfsa');
  assertApprox(tfsaMin, 0, 0.01, 'TFSA has no minimum withdrawal');
}

// =============================================================================
// SOCIAL SECURITY TAXABILITY PHASE-IN TESTS
// =============================================================================

function testSocialSecurityPhaseIn(): void {
  section('SOCIAL SECURITY TAXABILITY PHASE-IN');

  console.log('\n--- Provisional income tiers (MFJ: base $32k, upper $44k) ---');

  // PI = other + 50% SS. $30k SS alone: PI = $15k <= $32k base -> $0 taxable
  const tier0 = calculateTaxableSocialSecurity(30000, 0, 'married_filing_jointly');
  assertApprox(tier0, 0, 0.01, 'SS-only retiree below base threshold pays $0 SS tax');

  // $30k SS + $25k other: PI = $40k, in 50% tier
  // taxable = min(0.5 * (40000 - 32000), 0.5 * 30000) = $4,000
  const tier1 = calculateTaxableSocialSecurity(30000, 25000, 'married_filing_jointly');
  assertApprox(tier1, 4000, 0.01, '50% tier: $4,000 of $30k SS taxable with $25k other income');

  // $30k SS + $60k other: PI = $75k > $44k upper
  // tier1 = min(0.5 * 12000, 15000) = $6,000
  // taxable = min(0.85 * (75000 - 44000) + 6000, 0.85 * 30000) = min($32,350, $25,500) = $25,500
  const tier2 = calculateTaxableSocialSecurity(30000, 60000, 'married_filing_jointly');
  assertApprox(tier2, 25500, 0.01, '85% cap: $25,500 of $30k SS taxable with $60k other income');

  console.log('\n--- Single filer thresholds (base $25k, upper $34k) ---');

  // $20k SS + $18k other: PI = $28k, 50% tier: min(0.5 * 3000, 10000) = $1,500
  const single1 = calculateTaxableSocialSecurity(20000, 18000, 'single');
  assertApprox(single1, 1500, 0.01, 'Single filer 50% tier calculation');

  const singleZero = calculateTaxableSocialSecurity(20000, 10000, 'single');
  assertApprox(singleZero, 0, 0.01, 'Single filer below base threshold pays $0');

  console.log('\n--- Frozen thresholds: far-future nominal incomes hit 85% ---');

  // Thresholds are not indexed, so decades of inflation push virtually any
  // real income over them in nominal terms.
  const future = calculateTaxableSocialSecurity(75000, 150000, 'married_filing_jointly');
  assertApprox(future, 75000 * 0.85, 0.01, 'Large nominal future income caps at 85% taxable');

  console.log('\n--- Engine: low-income retiree pays no federal tax on SS ---');

  // Small Roth + modest SS stream: Roth withdrawals aren't income, so
  // provisional income stays below the base threshold -> $0 federal tax.
  const rothAccount: Account = {
    id: 'roth',
    name: 'Roth IRA',
    type: 'roth_ira',
    balance: 500000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };
  const lowProfile: Profile = {
    currentAge: 67,
    retirementAge: 67,
    lifeExpectancy: 70,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };
  const lowAssumptions: Assumptions = {
    inflationRate: 0,
    safeWithdrawalRate: 0.04, // $20k/yr from Roth
    retirementReturnRate: 0,
  };
  const ssStreams: IncomeStream[] = [
    { id: 'ss', name: 'Social Security', monthlyAmount: 2000, startAge: 67, taxTreatment: 'social_security' },
  ];
  const lowAccum = calculateAccumulation([rothAccount], lowProfile, usConfig);
  const lowResult = calculateWithdrawals([rothAccount], lowProfile, lowAssumptions, lowAccum, usConfig, ssStreams);
  const lowYear = lowResult.yearlyWithdrawals[0];
  // $24k SS, PI = $12k <= $32k base -> $0 taxable SS -> $0 federal tax
  assertApprox(lowYear.federalTax, 0, 0.01, 'Roth + modest SS retiree pays $0 federal tax (was taxed at 85% flat before)');
}

// =============================================================================
// INFLATION INDEXING TESTS
// =============================================================================

function testInflationIndexing(): void {
  section('INFLATION INDEXING (BRACKETS & THRESHOLDS)');

  console.log('\n--- Scaled brackets double tax for doubled income ---');

  // With indexFactor 2, doubled nominal income should produce exactly
  // doubled nominal tax (constant real tax).
  const base = calculateFederalIncomeTax(50000, 'married_filing_jointly');
  const indexed = calculateFederalIncomeTax(100000, 'married_filing_jointly', 2);
  assertApprox(indexed, base * 2, 0.01, 'Federal income tax scales linearly with indexed brackets');

  const baseTotal = calculateTotalFederalTax(100000, 50000, 'married_filing_jointly');
  const indexedTotal = calculateTotalFederalTax(200000, 100000, 'married_filing_jointly', 2);
  assertApprox(indexedTotal, baseTotal * 2, 0.01, 'Total federal tax (ordinary + gains) scales with index factor');

  const caProfileON: Profile = {
    country: 'CA',
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 90,
    region: 'ON',
  };
  const caBase = caConfig.calculateYearlyTaxes(60000, 20000, caProfileON);
  const caIndexed = caConfig.calculateYearlyTaxes(120000, 40000, caProfileON, 2);
  assertApprox(caIndexed.federalTax, caBase.federalTax * 2, 0.01, 'CA federal tax scales with index factor');
  // The Ontario Health Premium is fixed in law, so it stays out of the
  // scaling: $600 on $70,000 of taxable income, $750 on $140,000.
  assertApprox(caIndexed.regionalTax - 750, (caBase.regionalTax - 600) * 2, 0.01,
    'CA provincial income tax scales with index factor (the health premium does not)');

  console.log('\n--- taxableIncome returned for means-testing ---');

  assertApprox(caBase.taxableIncome, 70000, 0.01, 'CA taxable income = ordinary + 50% of gains');
  const usTaxes = usConfig.calculateYearlyTaxes(60000, 20000, {
    country: 'US', currentAge: 65, retirementAge: 65, lifeExpectancy: 90,
    region: 'CA', filingStatus: 'married_filing_jointly', stateTaxRate: 0,
  });
  assertApprox(usTaxes.taxableIncome, 80000, 0.01, 'US taxable income = ordinary + gains');

  console.log('\n--- Constant real income means constant real tax ---');

  // A retiree whose spending (and thus income) tracks inflation exactly
  // should pay a constant tax in TODAY'S dollars — indexed brackets remove
  // artificial bracket creep.
  const account: Account = {
    id: 'trad',
    name: 'Traditional',
    type: 'traditional_401k',
    balance: 1500000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };
  const profile: Profile = {
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 72, // Stop before RMD age so income is purely spending-driven
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };
  const assumptions: Assumptions = {
    inflationRate: 0.03,
    safeWithdrawalRate: 0.04,
    retirementReturnRate: 0.05,
  };
  const accum = calculateAccumulation([account], profile, usConfig);
  const result = calculateWithdrawals([account], profile, assumptions, accum, usConfig);

  // From 2029: the deduction for seniors, a fixed amount, ends after 2028.
  const firstYear = result.yearlyWithdrawals.find(y => y.year === 2029)!;
  const lastYear = result.yearlyWithdrawals[result.yearlyWithdrawals.length - 1];
  const firstRealTax = firstYear.totalTax / Math.pow(1.03, firstYear.age - 65);
  const lastRealTax = lastYear.totalTax / Math.pow(1.03, lastYear.age - 65);
  assertApprox(lastRealTax, firstRealTax, firstRealTax * 0.01, 'Real tax constant across years for constant real income');

  console.log('\n--- OAS clawback: constant real units over long horizons ---');

  // A 35-year-old Canadian with modest real retirement income (well under
  // the real clawback threshold) must keep FULL OAS even 50 years out.
  // This is the regression test for the nominal-vs-today's-dollar mismatch
  // that previously zeroed OAS for middle-income retirees by age ~73.
  const oasAccount: Account = {
    id: 'rrsp',
    name: 'RRSP',
    type: 'rrsp',
    balance: 300000,
    annualContribution: 10000,
    contributionGrowthRate: 0.02,
    returnRate: 0.06,
  };
  const oasProfile: Profile = {
    country: 'CA',
    currentAge: 35,
    retirementAge: 65,
    lifeExpectancy: 90,
    region: 'ON',
    socialSecurityBenefit: 0, // No CPP, isolate OAS
    socialSecurityStartAge: 65,
    secondaryBenefitStartAge: 65,
    secondaryBenefitAmount: OAS_MAX_MONTHLY * 12,
  };
  const oasAssumptions: Assumptions = {
    inflationRate: 0.03,
    safeWithdrawalRate: 0.04,
    retirementReturnRate: 0.05,
  };
  const oasAccum = calculateAccumulation([oasAccount], oasProfile, caConfig);
  const oasResult = calculateWithdrawals([oasAccount], oasProfile, oasAssumptions, oasAccum, caConfig, []);

  const fullOAS = OAS_MAX_MONTHLY * 12;
  const age85 = oasResult.yearlyWithdrawals.find(y => y.age === 85);
  assert(age85 !== undefined, 'Has data at age 85');
  if (age85) {
    const oasReal85 = age85.governmentBenefitIncome / Math.pow(1.03, 85 - 35);
    // Full OAS, with the 10% increase from 75
    assertApprox(oasReal85, fullOAS * 1.1, 1, `Mid-income retiree keeps full OAS at 85 (real $${oasReal85.toFixed(0)})`);
  }

  // A genuinely high-real-income retiree ($200k+ real) must still be
  // clawed back, decades in the future.
  const richAccount: Account = {
    ...oasAccount,
    id: 'rrsp-rich',
    balance: 1500000,
    annualContribution: 50000,
  };
  const richAccum = calculateAccumulation([richAccount], oasProfile, caConfig);
  const richResult = calculateWithdrawals([richAccount], oasProfile, oasAssumptions, richAccum, caConfig, []);
  const richAge75 = richResult.yearlyWithdrawals.find(y => y.age === 75);
  if (richAge75) {
    const oasRealRich = richAge75.governmentBenefitIncome / Math.pow(1.03, 75 - 35);
    assert(oasRealRich < fullOAS - 1, `High-real-income retiree still clawed back (real OAS $${oasRealRich.toFixed(0)} < $${fullOAS.toFixed(0)})`);
  }

  console.log('\n--- TFSA withdrawals do not trigger OAS clawback ---');

  // Tax-free withdrawals are not income for clawback purposes. From year 2
  // on (year 1 uses the target-spending estimate), a TFSA-funded retiree
  // keeps full OAS despite large withdrawals.
  const tfsaAccount: Account = {
    id: 'tfsa',
    name: 'TFSA',
    type: 'tfsa',
    balance: 3000000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };
  const tfsaProfile: Profile = {
    country: 'CA',
    currentAge: 71,
    retirementAge: 71,
    lifeExpectancy: 75,
    region: 'ON',
    socialSecurityBenefit: 0,
    socialSecurityStartAge: 65,
    secondaryBenefitStartAge: 65,
    secondaryBenefitAmount: OAS_MAX_MONTHLY * 12,
  };
  const tfsaAssumptions: Assumptions = {
    inflationRate: 0,
    safeWithdrawalRate: 0.04, // $120k/yr spending, all from TFSA
    retirementReturnRate: 0,
  };
  const tfsaAccum = calculateAccumulation([tfsaAccount], tfsaProfile, caConfig);
  const tfsaResult = calculateWithdrawals([tfsaAccount], tfsaProfile, tfsaAssumptions, tfsaAccum, caConfig, []);
  const tfsaYear2 = tfsaResult.yearlyWithdrawals[1];
  assertApprox(tfsaYear2.governmentBenefitIncome, fullOAS, 0.01, 'TFSA-funded retiree keeps full OAS (year 2+)');
}

// =============================================================================
// EARLY WITHDRAWAL PENALTY TESTS
// =============================================================================

function testEarlyWithdrawalPenalties(): void {
  section('EARLY WITHDRAWAL PENALTY TESTS');

  console.log('\n--- US Traditional IRA Early Withdrawal ---');

  // Test early withdrawal at age 55 (before 59.5)
  const penaltyInfo1 = usConfig.getPenaltyInfo('traditional_ira');
  assert(penaltyInfo1.appliesToAccountType, 'Traditional IRA has penalty');
  assertApprox(penaltyInfo1.penaltyAge, 59.5, 0.01, 'Penalty age is 59.5');
  assertApprox(penaltyInfo1.penaltyRate, 0.10, 0.01, 'Penalty rate is 10%');

  const penalty1 = usConfig.calculateEarlyWithdrawalPenalty(10000, 'traditional_ira', 55);
  assertApprox(penalty1, 1000, 0.01, '$10k withdrawal at 55 = $1,000 penalty');

  // Test no penalty after 59.5
  const penalty2 = usConfig.calculateEarlyWithdrawalPenalty(10000, 'traditional_ira', 60);
  assertApprox(penalty2, 0, 0.01, '$10k withdrawal at 60 = $0 penalty');

  console.log('\n--- US Traditional 401(k) Early Withdrawal ---');

  // Test traditional 401(k) also has penalty
  const penaltyInfo401k = usConfig.getPenaltyInfo('traditional_401k');
  assert(penaltyInfo401k.appliesToAccountType, 'Traditional 401(k) has penalty');
  assertApprox(penaltyInfo401k.penaltyAge, 59.5, 0.01, 'Penalty age is 59.5 for 401(k)');

  const penalty401k = usConfig.calculateEarlyWithdrawalPenalty(50000, 'traditional_401k', 58);
  assertApprox(penalty401k, 5000, 0.01, '$50k withdrawal at 58 = $5,000 penalty');

  console.log('\n--- US Roth IRA (No Penalty) ---');

  const penaltyInfo2 = usConfig.getPenaltyInfo('roth_ira');
  assert(!penaltyInfo2.appliesToAccountType, 'Roth IRA has no penalty');

  const penalty3 = usConfig.calculateEarlyWithdrawalPenalty(10000, 'roth_ira', 55);
  assertApprox(penalty3, 0, 0.01, 'Roth IRA withdrawal at 55 = $0 penalty');

  console.log('\n--- US Taxable Account (No Penalty) ---');

  const penaltyInfo3 = usConfig.getPenaltyInfo('taxable');
  assert(!penaltyInfo3.appliesToAccountType, 'Taxable account has no penalty');

  const penaltyTaxable = usConfig.calculateEarlyWithdrawalPenalty(10000, 'taxable', 40);
  assertApprox(penaltyTaxable, 0, 0.01, 'Taxable account withdrawal = $0 penalty');

  console.log('\n--- US HSA Account (No Penalty) ---');

  const penaltyInfoHSA = usConfig.getPenaltyInfo('hsa');
  assert(!penaltyInfoHSA.appliesToAccountType, 'HSA account has no penalty');

  const penaltyHSA = usConfig.calculateEarlyWithdrawalPenalty(10000, 'hsa', 40);
  assertApprox(penaltyHSA, 0, 0.01, 'HSA account withdrawal = $0 penalty');

  console.log('\n--- Canada RRSP (No Penalty System) ---');

  const caConfig = getCountryConfig('CA');
  const penaltyInfo4 = caConfig.getPenaltyInfo('rrsp');
  assert(!penaltyInfo4.appliesToAccountType, 'Canadian RRSP has no US-style penalty');

  const penalty4 = caConfig.calculateEarlyWithdrawalPenalty(10000, 'rrsp', 55);
  assertApprox(penalty4, 0, 0.01, 'Canadian RRSP withdrawal = $0 penalty');

  console.log('\n--- Canada RRIF (No Penalty System) ---');

  const penaltyInfoRRIF = caConfig.getPenaltyInfo('rrif');
  assert(!penaltyInfoRRIF.appliesToAccountType, 'Canadian RRIF has no US-style penalty');

  const penaltyRRIF = caConfig.calculateEarlyWithdrawalPenalty(10000, 'rrif', 65);
  assertApprox(penaltyRRIF, 0, 0.01, 'Canadian RRIF withdrawal = $0 penalty');

  console.log('\n--- Edge Case: Exact Penalty Age ---');

  // Test exactly at 59.5 years old
  const penaltyExact = usConfig.calculateEarlyWithdrawalPenalty(10000, 'traditional_ira', 59.5);
  assertApprox(penaltyExact, 0, 0.01, 'Withdrawal at exactly 59.5 = $0 penalty');

  // Test just before 59.5
  const penaltyJustBefore = usConfig.calculateEarlyWithdrawalPenalty(10000, 'traditional_ira', 59.4);
  assertApprox(penaltyJustBefore, 1000, 0.01, 'Withdrawal at 59.4 = $1,000 penalty');
}

// =============================================================================
// WITHDRAWAL WITH CONFIGURABLE START AGE TESTS
// =============================================================================

function testWithdrawalWithConfigurableAge(): void {
  section('WITHDRAWAL WITH CONFIGURABLE START AGE TESTS');

  console.log('\n--- Early Retirement with Delayed IRA Access ---');

  // Scenario: Retire at 52, traditional IRA not available until 60
  const earlyRetireAccounts: Account[] = [
    {
      id: '1',
      name: 'Taxable Brokerage',
      type: 'taxable',
      balance: 600000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0.05,
      withdrawalRules: { startAge: 52 },  // Available immediately
    },
    {
      id: '2',
      name: 'Traditional IRA',
      type: 'traditional_ira',
      balance: 600000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0.05,
      withdrawalRules: { startAge: 60 },  // Not available until 60
    },
  ];

  const earlyRetireProfile: Profile = {
    country: 'US',
    currentAge: 52,
    retirementAge: 52,
    lifeExpectancy: 90,
    region: 'CA',
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
    socialSecurityBenefit: 30000,
    socialSecurityStartAge: 67,
  };

  const earlyRetireAssumptions: Assumptions = {
    inflationRate: 0.03,
    safeWithdrawalRate: 0.04,
    retirementReturnRate: 0.05,
  };

  // No accumulation phase (already retired)
  const emptyAccumulation: AccumulationResult = {
    yearlyBalances: [],
    finalBalances: {
      '1': 600000,
      '2': 600000,
    },
    totalAtRetirement: 1200000,
    breakdownByGroup: {
      'Taxable': 600000,
      'Traditional': 600000,
    },
  };

  const result = calculateWithdrawals(
    earlyRetireAccounts,
    earlyRetireProfile,
    earlyRetireAssumptions,
    emptyAccumulation,
    usConfig
  );

  // At age 52-59, should only withdraw from taxable
  const age55Year = result.yearlyWithdrawals.find(y => y.age === 55);
  assert(age55Year !== undefined, 'Has withdrawal data for age 55');
  if (age55Year) {
    assert(age55Year.withdrawals['1'] > 0, 'Withdraws from taxable at age 55');
    assertApprox(age55Year.withdrawals['2'] || 0, 0, 0.01, 'Does not withdraw from IRA at age 55');
    assertApprox(age55Year.totalPenalties, 0, 0.01, 'No penalties when using taxable only');
  }

  // At age 60, IRA becomes available
  const age60Year = result.yearlyWithdrawals.find(y => y.age === 60);
  assert(age60Year !== undefined, 'Has withdrawal data for age 60');
  if (age60Year) {
    // Should be able to withdraw from both now
    assert(age60Year.withdrawals['2'] >= 0, 'IRA is now available at age 60');
    assertApprox(age60Year.totalPenalties, 0, 0.01, 'No penalties at age 60 (penalty-free age)');
  }

  console.log('\n--- Early Withdrawal with Penalty ---');

  // Scenario: Retire at 52, need to tap IRA early (before 60)
  const penaltyAccounts: Account[] = [
    {
      id: '1',
      name: 'Taxable Brokerage',
      type: 'taxable',
      balance: 200000,  // Not enough to cover needs
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0.05,
      withdrawalRules: { startAge: 52 },
    },
    {
      id: '2',
      name: 'Traditional IRA',
      type: 'traditional_ira',
      balance: 1000000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0.05,
      withdrawalRules: { startAge: 60 },  // Set to 60, but will be forced earlier
    },
  ];

  const penaltyProfile: Profile = {
    country: 'US',
    currentAge: 52,
    retirementAge: 52,
    lifeExpectancy: 90,
    region: 'CA',
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
    socialSecurityBenefit: 0,
    socialSecurityStartAge: 67,
  };

  const penaltyAccumulation: AccumulationResult = {
    yearlyBalances: [],
    finalBalances: {
      '1': 200000,
      '2': 1000000,
    },
    totalAtRetirement: 1200000,
    breakdownByGroup: {
      'Taxable': 200000,
      'Traditional': 1000000,
    },
  };

  const penaltyResult = calculateWithdrawals(
    penaltyAccounts,
    penaltyProfile,
    earlyRetireAssumptions,
    penaltyAccumulation,
    usConfig
  );

  // First year: $48k target spending, only $200k taxable available
  // Will need to dip into IRA early, triggering 10% penalty
  const age52Year = penaltyResult.yearlyWithdrawals[0];
  assert(age52Year.age === 52, 'First year is age 52');

  // Should deplete taxable in first few years and start using IRA
  const hasEarlyPenalty = penaltyResult.yearlyWithdrawals
    .filter(y => y.age < 60)
    .some(y => y.totalPenalties > 0);
  assert(hasEarlyPenalty, 'Has early withdrawal penalties before age 60');

  // After 60, penalties should stop
  const age61Year = penaltyResult.yearlyWithdrawals.find(y => y.age === 61);
  if (age61Year) {
    assertApprox(age61Year.totalPenalties, 0, 0.01, 'No penalties after age 60');
  }
}

// =============================================================================
// WITHDRAWAL DEFAULTS TESTS
// =============================================================================

function testWithdrawalDefaults(): void {
  section('WITHDRAWAL DEFAULTS TESTS');

  console.log('\n--- US Traditional Account Defaults ---');

  const usTraditionalAccount: Account = {
    id: '1',
    name: 'Traditional IRA',
    type: 'traditional_ira',
    balance: 100000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0.07,
  };

  // Born 1950: RMD age 73
  const defaultAge1 = getDefaultWithdrawalAge(usTraditionalAccount, 65, usConfig, 1950);
  assertApprox(defaultAge1, 60, 0.01, 'US traditional IRA defaults to age 60');

  const maxAge1 = getMaxWithdrawalAge(usTraditionalAccount, 90, usConfig, 1950);
  assertApprox(maxAge1, 73, 0.01, 'US traditional IRA max age is 73 (born before 1960)');

  // Born 1960 or later: RMD age 75 (SECURE 2.0)
  const maxAge1b = getMaxWithdrawalAge(usTraditionalAccount, 90, usConfig, 1990);
  assertApprox(maxAge1b, 75, 0.01, 'US traditional IRA max age is 75 (born 1960 or later)');

  console.log('\n--- US Roth Account Defaults ---');

  const usRothAccount: Account = {
    id: '2',
    name: 'Roth IRA',
    type: 'roth_ira',
    balance: 100000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0.07,
  };

  const defaultAge2 = getDefaultWithdrawalAge(usRothAccount, 65, usConfig, 1990);
  assertApprox(defaultAge2, 65, 0.01, 'US Roth IRA defaults to retirement age');

  const maxAge2 = getMaxWithdrawalAge(usRothAccount, 90, usConfig, 1990);
  assertApprox(maxAge2, 90, 0.01, 'US Roth IRA max age is life expectancy');

  console.log('\n--- Canada RRSP Defaults ---');

  const caConfig = getCountryConfig('CA');
  const caRRSPAccount: Account = {
    id: '3',
    name: 'RRSP',
    type: 'rrsp',
    balance: 100000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0.07,
  };

  const defaultAge3 = getDefaultWithdrawalAge(caRRSPAccount, 65, caConfig, 1990);
  assertApprox(defaultAge3, 65, 0.01, 'Canadian RRSP defaults to retirement age');

  const maxAge3 = getMaxWithdrawalAge(caRRSPAccount, 90, caConfig, 1990);
  assertApprox(maxAge3, 72, 0.01, 'Canadian RRSP max age is 72 (first RRIF minimum year, any birth year)');

  // Employer RRSP and FHSA are subject to the same conversion cap
  const caEmployerRRSP: Account = { ...caRRSPAccount, id: '4', type: 'employer_rrsp' };
  assertApprox(getMaxWithdrawalAge(caEmployerRRSP, 90, caConfig, 1990), 72, 0.01,
    'Canadian employer RRSP max age is 72');
  const caFHSA: Account = { ...caRRSPAccount, id: '5', type: 'fhsa' };
  assertApprox(getMaxWithdrawalAge(caFHSA, 90, caConfig, 1990), 72, 0.01,
    'Canadian FHSA max age is 72');
}

// =============================================================================
// INCOME STREAM CALCULATOR TESTS
// =============================================================================

function testIncomeStreamCalculator(): void {
  section('INCOME STREAM CALCULATOR');

  console.log('\n--- No streams ---');
  const emptyResult = calculateIncomeStreamBenefits([], 67);
  assertApprox(emptyResult.totalIncome, 0, 0.01, 'No streams = $0 income');

  console.log('\n--- Single SS stream at start age ---');
  const ssStream: IncomeStream = {
    id: 'ss1',
    name: 'Social Security',
    monthlyAmount: 2500,
    startAge: 67,
    taxTreatment: 'social_security',
  };
  const ssResult = calculateIncomeStreamBenefits([ssStream], 67);
  assertApprox(ssResult.totalIncome, 30000, 0.01, '$2500/mo = $30,000/yr at start age');
  assertApprox(ssResult.byTaxTreatment.social_security, 30000, 0.01, 'All in social_security bucket');
  assertApprox(ssResult.byTaxTreatment.fully_taxable, 0, 0.01, 'Nothing in fully_taxable');
  assertApprox(ssResult.byTaxTreatment.other_income, 0, 0.01, 'Nothing in other_income');
  assertApprox(ssResult.byTaxTreatment.tax_free, 0, 0.01, 'Nothing in tax_free');

  console.log('\n--- Before start age ---');
  const beforeResult = calculateIncomeStreamBenefits([ssStream], 65);
  assertApprox(beforeResult.totalIncome, 0, 0.01, 'No income before start age');

  console.log('\n--- Multiple streams with different start ages ---');
  const streams: IncomeStream[] = [
    { id: 'ss1', name: "Josh's SS", monthlyAmount: 2500, startAge: 67, taxTreatment: 'social_security' },
    { id: 'ss2', name: "Spouse's SS", monthlyAmount: 2000, startAge: 70, taxTreatment: 'social_security' },
    { id: 'pension1', name: "Spouse's NC Pension", monthlyAmount: 3000, startAge: 65, taxTreatment: 'fully_taxable' },
  ];

  const at65 = calculateIncomeStreamBenefits(streams, 65);
  assertApprox(at65.totalIncome, 36000, 0.01, 'Age 65: only pension ($3000/mo)');
  assertApprox(at65.byTaxTreatment.fully_taxable, 36000, 0.01, 'Pension in fully_taxable');
  assertApprox(at65.byTaxTreatment.social_security, 0, 0.01, 'No SS yet');

  const at67 = calculateIncomeStreamBenefits(streams, 67);
  assertApprox(at67.totalIncome, 66000, 0.01, 'Age 67: pension + one SS');
  assertApprox(at67.byTaxTreatment.social_security, 30000, 0.01, "Josh's SS active");

  const at70 = calculateIncomeStreamBenefits(streams, 70);
  assertApprox(at70.totalIncome, 90000, 0.01, 'Age 70: all streams active');
  assertApprox(at70.byTaxTreatment.social_security, 54000, 0.01, 'Both SS streams');

  console.log('\n--- Tax-free stream ---');
  const vaDisability: IncomeStream = {
    id: 'va1', name: 'VA Disability', monthlyAmount: 1500, startAge: 60, taxTreatment: 'tax_free',
  };
  const vaResult = calculateIncomeStreamBenefits([vaDisability], 65);
  assertApprox(vaResult.totalIncome, 18000, 0.01, 'VA disability income');
  assertApprox(vaResult.byTaxTreatment.tax_free, 18000, 0.01, 'All in tax_free bucket');

  console.log('\n--- End age: income stops after endAge ---');
  const tempJob: IncomeStream = {
    id: 'job1', name: 'Part-time Work', monthlyAmount: 3000, startAge: 52, endAge: 62, taxTreatment: 'other_income',
  };
  const atAge55 = calculateIncomeStreamBenefits([tempJob], 55);
  assertApprox(atAge55.totalIncome, 36000, 0.01, 'Active at age 55: $3000/mo = $36k/yr');
  assertApprox(atAge55.byTaxTreatment.other_income, 36000, 0.01, 'All in other_income bucket');

  const atAge62 = calculateIncomeStreamBenefits([tempJob], 62);
  assertApprox(atAge62.totalIncome, 36000, 0.01, 'Still active at endAge 62 (inclusive)');

  const atAge63 = calculateIncomeStreamBenefits([tempJob], 63);
  assertApprox(atAge63.totalIncome, 0, 0.01, 'No income after endAge');

  const atAge51 = calculateIncomeStreamBenefits([tempJob], 51);
  assertApprox(atAge51.totalIncome, 0, 0.01, 'No income before startAge');

  console.log('\n--- End age with mixed streams ---');
  const mixedStreams: IncomeStream[] = [
    { id: 'job1', name: 'Part-time', monthlyAmount: 2000, startAge: 52, endAge: 60, taxTreatment: 'other_income' },
    { id: 'ss1', name: 'Social Security', monthlyAmount: 2500, startAge: 67, taxTreatment: 'social_security' },
  ];
  const mixedAt55 = calculateIncomeStreamBenefits(mixedStreams, 55);
  assertApprox(mixedAt55.totalIncome, 24000, 0.01, 'Age 55: only part-time job');
  const mixedAt65 = calculateIncomeStreamBenefits(mixedStreams, 65);
  assertApprox(mixedAt65.totalIncome, 0, 0.01, 'Age 65: job ended, SS not started');
  const mixedAt67 = calculateIncomeStreamBenefits(mixedStreams, 67);
  assertApprox(mixedAt67.totalIncome, 30000, 0.01, 'Age 67: only SS');

  console.log('\n--- other_income tax treatment ---');
  const otherStream: IncomeStream = {
    id: 'other1', name: 'Consulting', monthlyAmount: 5000, startAge: 60, taxTreatment: 'other_income',
  };
  const otherResult = calculateIncomeStreamBenefits([otherStream], 65);
  assertApprox(otherResult.totalIncome, 60000, 0.01, 'Other income: $5000/mo = $60k/yr');
  assertApprox(otherResult.byTaxTreatment.other_income, 60000, 0.01, 'All in other_income bucket');
  assertApprox(otherResult.byTaxTreatment.fully_taxable, 0, 0.01, 'Nothing in fully_taxable');
  assertApprox(otherResult.byTaxTreatment.social_security, 0, 0.01, 'Nothing in social_security');
}

// =============================================================================
// NUMBER FIELD PARSING TESTS
// =============================================================================

function testNumberInputParsing(): void {
  section('NUMBER FIELD PARSING');

  console.log('\n--- Plain numbers and separators ---');
  assert(parseNumberInput('150000') === 150000, 'Plain digits parse');
  assert(parseNumberInput('150,000') === 150000, 'Thousands separators are ignored');
  assert(parseNumberInput(' $1,234.50 ') === 1234.5, 'Dollar sign and spaces are ignored');
  assert(parseNumberInput('5.5%') === 5.5, 'Percent sign is ignored');
  assert(parseNumberInput('-12') === -12, 'Negative numbers parse');
  assert(parseNumberInput('.5') === 0.5, 'Leading decimal point parses');

  console.log('\n--- k / m / b suffixes ---');
  assert(parseNumberInput('150k') === 150000, '"150k" is 150,000');
  assert(parseNumberInput('150K') === 150000, '"150K" is 150,000 (any case)');
  assert(parseNumberInput('1.5m') === 1500000, '"1.5m" is 1,500,000');
  assert(parseNumberInput('2M') === 2000000, '"2M" is 2,000,000');
  assert(parseNumberInput('1.1k') === 1100, '"1.1k" is exactly 1,100');
  assert(parseNumberInput('$1.2b') === 1200000000, '"$1.2b" is 1.2 billion');
  assert(parseNumberInput('1,500k') === 1500000, 'Separators and a suffix together');

  console.log('\n--- Rejected input (field keeps its previous value) ---');
  assert(parseNumberInput('1e9') === null, '"1e9" is rejected, not read as 19');
  assert(parseNumberInput('abc') === null, 'Letters are rejected');
  assert(parseNumberInput('150x') === null, 'An unknown suffix is rejected');
  assert(parseNumberInput('15k0') === null, 'A suffix in the middle is rejected');
  assert(parseNumberInput('12-3') === null, 'A stray minus is rejected');
  assert(parseNumberInput('') === null, 'Blank returns null (the field decides what blank means)');
  assert(parseNumberInput('k') === null, 'A suffix alone is rejected');
}

// =============================================================================
// DEFAULT WITHDRAWAL AGES (IN MEMORY ONLY) TESTS
// =============================================================================

function testWithdrawalAgesFollowRetirement(): void {
  section('DEFAULT WITHDRAWAL AGES FOLLOW RETIREMENT AGE');

  const roth: Account = {
    id: 'roth', name: 'Roth IRA', type: 'roth_ira', balance: 400000,
    annualContribution: 0, contributionGrowthRate: 0, returnRate: 0.05,
  };
  const traditional: Account = {
    id: 'trad', name: '401(k)', type: 'traditional_401k', balance: 300000,
    annualContribution: 0, contributionGrowthRate: 0, returnRate: 0.05,
  };

  console.log('\n--- Filling in the default ---');
  const at55 = withWithdrawalAge(roth, { retirementAge: 55, currentAge: 50 }, usConfig);
  assertApprox(at55.withdrawalRules?.startAge ?? 0, 55, 0.01, 'Roth IRA with no rule starts at a retirement age of 55');
  const at65 = withWithdrawalAge(roth, { retirementAge: 65, currentAge: 50 }, usConfig);
  assertApprox(at65.withdrawalRules?.startAge ?? 0, 65, 0.01, 'The same account follows a retirement age of 65');
  assert(roth.withdrawalRules === undefined, 'The stored account is not changed');
  const chosen = withWithdrawalAge({ ...roth, withdrawalRules: { startAge: 70 } }, { retirementAge: 55, currentAge: 50 }, usConfig);
  assertApprox(chosen.withdrawalRules?.startAge ?? 0, 70, 0.01, 'A chosen age is kept');

  console.log('\n--- What the account form stores ---');
  assert(chosenWithdrawalRules(65, 65) === undefined, 'An age equal to the default stores no rule');
  assert(chosenWithdrawalRules(undefined, 65) === undefined, 'An untouched age stores no rule');
  assert(chosenWithdrawalRules(62, 65)?.startAge === 62, 'An age that differs from the default is stored');

  console.log('\n--- Retiring early with default ages ---');
  const profile: Profile = {
    currentAge: 54, retirementAge: 55, lifeExpectancy: 70, region: 'CA',
    filingStatus: 'single', stateTaxRate: 0,
  };
  const assumptions: Assumptions = { inflationRate: 0.02, safeWithdrawalRate: 0.04, retirementReturnRate: 0.05 };
  const accounts = [roth, traditional].map(a => withWithdrawalAge(a, profile, usConfig));
  const accumulation = calculateAccumulation(accounts, profile, usConfig);
  const result = calculateWithdrawals(accounts, profile, assumptions, accumulation, usConfig);
  const penalties = (r: RetirementResult) => r.yearlyWithdrawals.reduce((sum, y) => sum + y.totalPenalties, 0);
  assertApprox(penalties(result), 0, 0.01, 'Retiring at 55, the Roth IRA covers 55–59 with no early-withdrawal penalty');
}

// =============================================================================
// SPENDING CHANGE VALIDATION TESTS
// =============================================================================

function testSpendingStepRules(): void {
  section('SPENDING CHANGE RULES');

  const base: Assumptions = {
    inflationRate: 0.02, safeWithdrawalRate: 0.04, retirementReturnRate: 0.05,
    spendingMode: 'amount', annualSpending: 80000,
  };

  console.log('\n--- Duplicate ages ---');
  const duplicates: Assumptions = {
    ...base,
    spendingSteps: [
      { fromAge: 75, annualSpending: 60000 },
      { fromAge: 75, annualSpending: 50000 },
    ],
  };
  assertApprox(spendingAtAge(duplicates, 76), 50000, 0.01, 'Of two changes at one age, the one listed last is used');
  assert(sortedSpendingSteps(duplicates.spendingSteps).length === 1, 'Sorted steps keep one change per age');
  const dupErrors = spendingStepErrors(duplicates.spendingSteps ?? [], 65);
  assert(dupErrors.every(e => e !== undefined && e.includes('75')), 'Both duplicate rows are flagged');

  console.log('\n--- Changes at or before retirement ---');
  const early: Assumptions = { ...base, spendingSteps: [{ fromAge: 65, annualSpending: 70000 }] };
  assertApprox(spendingAtAge(early, 65), 70000, 0.01, 'A change at the retirement age replaces the base amount from retirement');
  const earlyErrors = spendingStepErrors(early.spendingSteps ?? [], 65);
  assert(earlyErrors[0] !== undefined && earlyErrors[0].includes('65'), 'A change at the retirement age is flagged');
  assert(spendingStepErrors([{ fromAge: 66, annualSpending: 1 }], 65)[0] === undefined, 'The year after retirement is accepted');

  console.log('\n--- Ordering and adding ---');
  const ordered = orderSpendingSteps([
    { fromAge: 85, annualSpending: 40000 },
    { fromAge: 72, annualSpending: 60000 },
  ]);
  assert(ordered[0].fromAge === 72 && ordered[1].fromAge === 85, 'The list is sorted by age');
  const next = nextSpendingStep([
    { fromAge: 85, annualSpending: 40000 },
    { fromAge: 72, annualSpending: 60000 },
  ], 80000, 65);
  assert(next.fromAge === 95, 'A new change starts ten years after the highest age, not the last row');
  assertApprox(next.annualSpending, 32000, 0.01, 'At 80% of the latest change');
  const first = nextSpendingStep([], 80000, 65);
  assert(first.fromAge === 75, 'The first change starts ten years after retirement');
  assertApprox(first.annualSpending, 64000, 0.01, 'At 80% of the base amount');
}

// =============================================================================
// INCOME STREAM WITHDRAWAL INTEGRATION TESTS
// =============================================================================

function testIncomeStreamWithdrawals(): void {
  section('INCOME STREAM WITHDRAWAL INTEGRATION');

  const account: Account = {
    id: 'test',
    name: 'Traditional 401k',
    type: 'traditional_401k',
    balance: 1000000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };

  const profileNoSS: Profile = {
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 68,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
    // No socialSecurityBenefit — it's in income streams now
  };

  const assumptions: Assumptions = {
    inflationRate: 0,  // No inflation for simpler testing
    safeWithdrawalRate: 0.04,
    retirementReturnRate: 0,
  };

  console.log('\n--- Income Streams Reduce Withdrawal Need ---');

  const ssStreams: IncomeStream[] = [
    {
      id: 'ss1',
      name: 'Social Security',
      monthlyAmount: 2500, // $30k/year
      startAge: 67,
      taxTreatment: 'social_security',
    },
  ];

  const accum = calculateAccumulation([account], profileNoSS, usConfig);
  const resultWithSS = calculateWithdrawals([account], profileNoSS, assumptions, accum, usConfig, ssStreams);

  const is65 = resultWithSS.yearlyWithdrawals.find(y => y.age === 65);
  const is67 = resultWithSS.yearlyWithdrawals.find(y => y.age === 67);

  assert(is65 !== undefined, 'Has data for age 65');
  assert(is67 !== undefined, 'Has data for age 67');

  if (is65 && is67) {
    assertApprox(is65.incomeStreamIncome, 0, 0.01, 'No income stream income at age 65');
    assert(is67.incomeStreamIncome > 0, 'Income stream income at age 67 > $0');
    assert(
      is67.totalWithdrawal < is65.totalWithdrawal,
      `Withdrawal decreases when income streams start ($${is67.totalWithdrawal.toFixed(0)} < $${is65.totalWithdrawal.toFixed(0)})`
    );
  }

  console.log('\n--- Multiple Income Streams (SS + Pension) ---');

  const multiStreams: IncomeStream[] = [
    { id: 'ss1', name: 'Social Security', monthlyAmount: 2500, startAge: 67, taxTreatment: 'social_security' },
    { id: 'pension1', name: 'State Pension', monthlyAmount: 3000, startAge: 65, taxTreatment: 'fully_taxable' },
  ];

  const resultMulti = calculateWithdrawals([account], profileNoSS, assumptions, accum, usConfig, multiStreams);

  const multi65 = resultMulti.yearlyWithdrawals.find(y => y.age === 65);
  const multi67 = resultMulti.yearlyWithdrawals.find(y => y.age === 67);

  if (multi65 && multi67) {
    assert(multi65.incomeStreamIncome > 0, 'Pension income at age 65');
    assert(
      multi67.incomeStreamIncome > multi65.incomeStreamIncome,
      'More income at 67 when SS kicks in'
    );
    assert(
      multi67.totalWithdrawal < multi65.totalWithdrawal,
      'Less portfolio withdrawal needed at 67'
    );
  }

  console.log('\n--- Tax-Free Income Stream ---');

  const taxFreeStreams: IncomeStream[] = [
    { id: 'va1', name: 'VA Disability', monthlyAmount: 2000, startAge: 65, taxTreatment: 'tax_free' },
  ];

  const resultTaxFree = calculateWithdrawals([account], profileNoSS, assumptions, accum, usConfig, taxFreeStreams);
  const resultNone = calculateWithdrawals([account], profileNoSS, assumptions, accum, usConfig, []);

  const tf65 = resultTaxFree.yearlyWithdrawals.find(y => y.age === 65);
  const none65 = resultNone.yearlyWithdrawals.find(y => y.age === 65);

  if (tf65 && none65) {
    assert(tf65.incomeStreamIncome > 0, 'Tax-free income counted in income streams');
    assert(
      tf65.totalWithdrawal < none65.totalWithdrawal,
      'Tax-free income reduces withdrawal need'
    );
    assert(
      tf65.federalTax <= none65.federalTax + 1,
      'Tax-free income does not increase federal tax'
    );
  }

  console.log('\n--- No Income Streams (empty array) ---');

  const resultEmpty = calculateWithdrawals([account], profileNoSS, assumptions, accum, usConfig, []);
  const empty65 = resultEmpty.yearlyWithdrawals.find(y => y.age === 65);
  if (empty65) {
    assertApprox(empty65.incomeStreamIncome, 0, 0.01, 'Empty streams = $0 income stream income');
  }

  console.log('\n--- Income Stream with endAge stops after endAge ---');

  const endAgeStreams: IncomeStream[] = [
    { id: 'job1', name: 'Part-time Work', monthlyAmount: 2000, startAge: 65, endAge: 66, taxTreatment: 'other_income' },
  ];

  const profileEndAge: Profile = {
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 70,
    filingStatus: 'married_filing_jointly',
    stateTaxRate: 0.05,
  };

  const accumEndAge = calculateAccumulation([account], profileEndAge, usConfig);
  const resultEndAge = calculateWithdrawals([account], profileEndAge, assumptions, accumEndAge, usConfig, endAgeStreams);

  const ea65 = resultEndAge.yearlyWithdrawals.find(y => y.age === 65);
  const ea66 = resultEndAge.yearlyWithdrawals.find(y => y.age === 66);
  const ea67 = resultEndAge.yearlyWithdrawals.find(y => y.age === 67);

  assert(ea65 !== undefined && ea66 !== undefined && ea67 !== undefined, 'Has data for ages 65-67');

  if (ea65 && ea66 && ea67) {
    assert(ea65.incomeStreamIncome > 0, 'Income stream active at age 65');
    assert(ea66.incomeStreamIncome > 0, 'Income stream active at endAge 66 (inclusive)');
    assertApprox(ea67.incomeStreamIncome, 0, 0.01, 'Income stream stopped after endAge');
    assert(
      ea67.totalWithdrawal > ea65.totalWithdrawal,
      `Withdrawal increases after stream ends ($${ea67.totalWithdrawal.toFixed(0)} > $${ea65.totalWithdrawal.toFixed(0)})`
    );
  }
}

// =============================================================================
// RUN ALL TESTS
// =============================================================================

// =============================================================================
// SALARY AND EMPLOYER CONTRIBUTIONS
// =============================================================================

function testEmployerContributions(): void {
  section('SALARY AND EMPLOYER CONTRIBUTIONS');

  const base: Account = {
    id: '401k',
    name: '401(k)',
    type: 'traditional_401k',
    balance: 0,
    annualContribution: 6000,
    contributionGrowthRate: 0,
    returnRate: 0,
  };

  console.log('\n--- Flat contribution plus a single match tier ---');
  // "3% regardless, plus 100% of what you put in up to 6% of pay":
  // contributing 6% of $100k gets 9% ($9,000) from the employer.
  const flatPlusMatch: Account = {
    ...base,
    employer: { flatPercent: 0.03, matchTiers: [{ rate: 1, upToPercent: 0.06 }] },
  };
  const at6 = calculateEmployerContribution(flatPlusMatch, 6000, 100000);
  assertApprox(at6.flat, 3000, 0.01, 'Flat 3% of $100k = $3,000');
  assertApprox(at6.match, 6000, 0.01, '100% match on 6% of pay = $6,000');
  assertApprox(at6.total, 9000, 0.01, 'Employer adds 9% in all');
  assertApprox(
    calculateEmployerContribution(flatPlusMatch, 0, 100000).total,
    3000,
    0.01,
    'Contributing nothing still gets the flat 3%'
  );
  assertApprox(
    calculateEmployerContribution(flatPlusMatch, 10000, 100000).total,
    9000,
    0.01,
    'Contributing past 6% adds no more match'
  );

  console.log('\n--- Stacked tiers ---');
  // 100% of the first 3%, then 50% of the next 2%.
  const tiers = [
    { rate: 1, upToPercent: 0.03 },
    { rate: 0.5, upToPercent: 0.05 },
  ];
  assertApprox(matchPercentOfSalary(tiers, 0.02), 0.02, 1e-9, '2% of pay: 2% matched');
  assertApprox(matchPercentOfSalary(tiers, 0.04), 0.035, 1e-9, '4% of pay: 3% + half of 1%');
  assertApprox(matchPercentOfSalary(tiers, 0.1), 0.04, 1e-9, '10% of pay: tops out at 4%');
  assertApprox(
    matchPercentOfSalary([...tiers].reverse(), 0.04),
    0.035,
    1e-9,
    'Tier order as entered does not matter'
  );

  console.log('\n--- Match cap and missing salary ---');
  const capped: Account = {
    ...base,
    employer: { flatPercent: 0.03, matchTiers: [{ rate: 1, upToPercent: 0.06 }], annualMatchCap: 2000 },
  };
  const cappedResult = calculateEmployerContribution(capped, 6000, 100000);
  assertApprox(cappedResult.match, 2000, 0.01, 'Match is held to the $2,000 cap');
  assertApprox(cappedResult.flat, 3000, 0.01, 'The cap does not touch the flat contribution');
  assertApprox(
    calculateEmployerContribution(flatPlusMatch, 6000, 0).total,
    0,
    0.01,
    'A salary-based formula adds nothing without a salary'
  );
  // The form converts the older match when an account salary is entered; if
  // the salary is cleared again, both are saved and the older match must still
  // count, as the form shows it.
  const convertedThenCleared: Account = {
    ...flatPlusMatch,
    employerMatchPercent: 0.5,
    employerMatchLimit: 3000,
  };
  assertApprox(
    calculateEmployerContribution(convertedThenCleared, 15000, 0).total,
    3000,
    0.01,
    'Without a salary the older match applies even when a formula is saved'
  );
  assertApprox(
    calculateEmployerContribution(convertedThenCleared, 15000, 100000).total,
    calculateEmployerContribution(flatPlusMatch, 15000, 100000).total,
    0.01,
    'With a salary the formula replaces the older match'
  );
  assertApprox(
    calculateEmployerContribution({ ...flatPlusMatch, type: 'roth_ira' }, 6000, 100000).total,
    0,
    0.01,
    'Accounts outside workplace plans get no employer money'
  );

  console.log('\n--- Converting the older contribution-based match ---');
  const legacy: Account = { ...base, employerMatchPercent: 0.5, employerMatchLimit: 3000 };
  const converted = convertLegacyMatch(legacy, 100000);
  assert(
    !!converted && converted.matchTiers.length === 1 && converted.matchTiers[0].upToPercent === 0.06,
    '50% up to $3,000 at $100k becomes 50% on pay up to 6%'
  );
  for (const contribution of [2000, 6000, 9000]) {
    assertApprox(
      calculateEmployerContribution({ ...base, employer: converted }, contribution, 100000).total,
      calculateEmployerContribution(legacy, contribution, 100000).total,
      0.01,
      `Converted formula matches the old one at $${contribution}`
    );
  }

  console.log('\n--- Percent-of-pay contributions grow with salary ---');
  const profile: Profile = {
    country: 'US',
    region: 'CA',
    currentAge: 40,
    retirementAge: 43,
    lifeExpectancy: 90,
    filingStatus: 'single',
    stateTaxRate: 0,
    salary: 100000,
    salaryGrowthRate: 0.03,
  };
  const percentAccount: Account = {
    ...flatPlusMatch,
    contributionMode: 'salaryPercent',
    contributionPercent: 0.06,
  };
  const accum = calculateAccumulation([percentAccount], profile, usConfig);
  const rows = accum.yearlyBalances;
  assertApprox(rows[0].salary, 100000, 0.01, 'Year 0 salary is the salary entered');
  assertApprox(rows[1].salary, 103000, 0.01, 'Year 1 salary includes a 3% raise');
  assertApprox(rows[1].contributions['401k'], 6180, 0.01, 'Year 1 contribution is 6% of the raised salary');
  assertApprox(rows[1].employerContributions['401k'], 9270, 0.01, 'Year 1 employer contribution is 9%');
  assertApprox(rows[3].contributions['401k'], 0, 0.01, 'No contribution in the retirement-age row');
  assertApprox(rows[3].employerContributions['401k'], 0, 0.01, 'No employer money in the retirement-age row');
  // No return: the balance is exactly the money put in over three years.
  assertApprox(
    accum.totalAtRetirement,
    (6000 + 9000) * (1 + 1.03 + 1.03 * 1.03),
    0.01,
    'Balance = three years of your 6% plus the employer 9%'
  );

  const noSalary = calculateAccumulation([percentAccount], { ...profile, salary: undefined }, usConfig);
  assertApprox(
    noSalary.yearlyBalances[0].contributions['401k'],
    6000,
    0.01,
    'Without a salary a percent-of-pay account falls back to its dollar amount'
  );
}

function testContributionLimits(): void {
  section('CONTRIBUTION LIMITS (US)');

  const profile: Profile = {
    country: 'US',
    region: 'CA',
    currentAge: 45,
    retirementAge: 65,
    lifeExpectancy: 90,
    filingStatus: 'single',
    stateTaxRate: 0,
  };
  const account = (id: string, type: Account['type'], contribution: number, extra: Partial<Account> = {}): Account => ({
    id,
    name: id,
    type,
    balance: 0,
    annualContribution: contribution,
    contributionGrowthRate: 0,
    returnRate: 0,
    ...extra,
  });
  const check = (accounts: Account[], p: Profile = profile, inflation = 0) =>
    checkContributionLimits(accounts, calculateAccumulation(accounts, p, usConfig), inflation);

  assert(check([account('a', 'traditional_401k', 25500)]).length === 0, '$25,500 to a 401(k) is within the limit');
  const over = check([account('a', 'traditional_401k', 20000), account('b', 'roth_401k', 10000)]);
  assert(
    over.length === 1 && over[0].kind === 'elective' && over[0].firstAge === 45,
    'Traditional and Roth 401(k)s share one limit: $30,000 is over this year'
  );

  // $30,000 a year from age 45 is over until the age-50 catch-up ($34,000).
  const catchUp = check([account('a', 'traditional_401k', 30000)], { ...profile, currentAge: 49 });
  assert(catchUp.length === 1 && catchUp[0].firstAge === 49, 'Over at 49, before catch-up');
  assert(
    check([account('a', 'traditional_401k', 30000)], { ...profile, currentAge: 50 }).length === 0,
    'Within the limit from 50 with the catch-up'
  );
  // $35,000 fits the 60–63 catch-up ($37,250) but not age 64's ($34,000).
  const superCatchUp = check([account('a', 'traditional_401k', 35000)], { ...profile, currentAge: 60 });
  assert(
    superCatchUp.length === 1 && superCatchUp[0].firstAge === 64,
    'The higher 60–63 catch-up covers $35,000 until 64'
  );

  const employerHeavy = check([
    account('a', 'traditional_401k', 25500, {
      employer: { flatPercent: 0.25, matchTiers: [{ rate: 1, upToPercent: 0.1 }] },
    }),
  ], { ...profile, salary: 200000, salaryGrowthRate: 0 });
  assert(
    employerHeavy.some(issue => issue.kind === 'annualAdditions') &&
      !employerHeavy.some(issue => issue.kind === 'elective'),
    'Employer money counts toward the $75,000 total limit, not your own $25,500'
  );

  assert(
    check([account('a', 'roth_ira', 7000), account('b', 'traditional_ira', 1000)]).length === 1,
    'IRAs share one limit: $8,000 across two is over $7,500'
  );
  assert(
    check([account('a', 'roth_ira', 8000)], { ...profile, currentAge: 50 }).length === 0,
    'IRA catch-up allows $8,600 from 50'
  );
  assert(check([account('a', 'hsa', 6000)]).length === 1, '$6,000 is over the self-only HSA limit');
  assert(
    check([account('a', 'hsa', 6000, { hsaCoverage: 'family' })]).length === 0,
    '$6,000 is within the family HSA limit'
  );

  // Limits rise with inflation, so a contribution growing at inflation stays
  // within it. The plan starts in 2026, a year before the 2027 tables, so
  // with 3% inflation this year's limit is $25,500 / 1.03.
  const thisYearsLimit = 25500 / 1.03;
  const indexed = check(
    [account('a', 'traditional_401k', thisYearsLimit, { contributionGrowthRate: 0.03 })],
    { ...profile, currentAge: 30 },
    0.03
  );
  assert(indexed.length === 0, 'Contributions growing with inflation stay within indexed limits');
  const outgrows = check(
    [account('a', 'traditional_401k', thisYearsLimit, { contributionGrowthRate: 0.05 })],
    { ...profile, currentAge: 30 },
    0.03
  );
  assert(outgrows.length === 1 && outgrows[0].firstAge === 31, 'Contributions growing faster than the limit go over');
}

function testNetInvestmentIncomeTax(): void {
  section('NET INVESTMENT INCOME TAX (US)');

  const mfj: Profile = {
    country: 'US', currentAge: 65, retirementAge: 65, lifeExpectancy: 90,
    filingStatus: 'married_filing_jointly', stateTaxRate: 0,
  };
  const single: Profile = { ...mfj, filingStatus: 'single' };

  console.log('\n--- 3.8% of the lesser of gains and MAGI over the threshold ---');

  // MFJ: MAGI = $100k + $300k = $400k, $150k over $250k; gains $300k.
  // NIIT = 3.8% x min($300k, $150k) = $5,700
  assertApprox(calculateNetInvestmentIncomeTax(300000, 100000, 'married_filing_jointly'), 5700, 0.01,
    'MFJ $100k ordinary + $300k gains: NIIT = 3.8% x $150k excess');

  // MFJ: MAGI = $150k + $90k = $240k, under $250k -> 0
  assertApprox(calculateNetInvestmentIncomeTax(90000, 150000, 'married_filing_jointly'), 0, 0.01,
    'MFJ MAGI below $250k: no NIIT');

  // MFJ: MAGI = $280k + $20k = $300k, $50k over; gains $20k are smaller.
  // NIIT = 3.8% x $20k = $760
  assertApprox(calculateNetInvestmentIncomeTax(20000, 280000, 'married_filing_jointly'), 760, 0.01,
    'MFJ gains smaller than the excess: NIIT = 3.8% x gains');

  // Single threshold is $200k: $150k + $100k = $250k, $50k over -> $1,900
  assertApprox(calculateNetInvestmentIncomeTax(100000, 150000, 'single'), 1900, 0.01,
    'Single: NIIT = 3.8% x $50k over $200k');

  // No gains, no NIIT however high ordinary income is
  assertApprox(calculateNetInvestmentIncomeTax(0, 1000000, 'single'), 0, 0.01,
    'No investment income: no NIIT');

  console.log('\n--- Included in calculateYearlyTaxes federal tax ---');

  // Regular tax on $100k ordinary + $300k gains (MFJ), by hand:
  // taxable ordinary = $100,000 - $33,200 = $66,800
  //   $25,600 x 10% = $2,560; $41,200 x 12% = $4,944 -> $7,504
  // gains stack from $66,800: $35,300 at 0% (to $102,100), $264,700 at 15%
  //   = $39,705
  // regular = $47,209; + NIIT $5,700 = $52,909
  const withNiit = usConfig.calculateYearlyTaxes(100000, 300000, mfj);
  assertApprox(withNiit.federalTax, 52909, 0.01,
    'Federal tax = regular $47,209 + NIIT $5,700');
  assertApprox(withNiit.federalTax - calculateTotalFederalTax(100000, 300000, 'married_filing_jointly'),
    5700, 0.01, 'calculateYearlyTaxes adds exactly the NIIT to the regular tax');
  assertApprox(usConfig.calculateYearlyTaxes(100000, 100000, single).federalTax -
    calculateTotalFederalTax(100000, 100000, 'single'), 0, 0.01,
    'Single MAGI exactly $200k: nothing added');

  console.log('\n--- Thresholds are not indexed ---');

  // At indexFactor 2 the threshold is still $250k: same $5,700
  assertApprox(calculateNetInvestmentIncomeTax(300000, 100000, 'married_filing_jointly'), 5700, 0.01,
    'NIIT takes no index factor');
  const indexed = usConfig.calculateYearlyTaxes(100000, 300000, mfj, 2);
  assertApprox(indexed.federalTax - calculateTotalFederalTax(100000, 300000, 'married_filing_jointly', 2),
    5700, 0.01, 'calculateYearlyTaxes at indexFactor 2: NIIT still on MAGI over $250k');
  // $240k of income is under the threshold today; at indexFactor 2 a real
  // $240k is nominal $480k, now $230k over a threshold that did not move.
  const realBelow = usConfig.calculateYearlyTaxes(160000, 160000, mfj, 2);
  assertApprox(realBelow.federalTax - calculateTotalFederalTax(160000, 160000, 'married_filing_jointly', 2),
    0.038 * 70000, 0.01, 'Doubled nominal income crosses the frozen threshold: 3.8% x $70k');
}

function testUSTaxCoverage(): void {
  section('US TAX COVERAGE (TABLES, UPPER BRACKETS, THRESHOLDS)');

  console.log('\n--- Uniform Lifetime Table (IRS Pub 590-B Table III) ---');

  // Distribution periods for ages 73-120, as published (2022 tables).
  const uniformLifetime: Record<number, number> = {
    73: 26.5, 74: 25.5, 75: 24.6, 76: 23.7, 77: 22.9, 78: 22.0, 79: 21.1,
    80: 20.2, 81: 19.4, 82: 18.5, 83: 17.7, 84: 16.8, 85: 16.0, 86: 15.2,
    87: 14.4, 88: 13.7, 89: 12.9, 90: 12.2, 91: 11.5, 92: 10.8, 93: 10.1,
    94: 9.5, 95: 8.9, 96: 8.4, 97: 7.8, 98: 7.3, 99: 6.8, 100: 6.4,
    101: 6.0, 102: 5.6, 103: 5.2, 104: 4.9, 105: 4.6, 106: 4.3, 107: 4.1,
    108: 3.9, 109: 3.7, 110: 3.5, 111: 3.4, 112: 3.3, 113: 3.1, 114: 3.0,
    115: 2.9, 116: 2.8, 117: 2.7, 118: 2.5, 119: 2.3, 120: 2.0,
  };
  const mismatched: string[] = [];
  const rmdMismatched: string[] = [];
  for (const [ageKey, divisor] of Object.entries(uniformLifetime)) {
    const age = Number(ageKey);
    if (getRMDDivisor(age) !== divisor) mismatched.push(`${age}: ${getRMDDivisor(age)} vs ${divisor}`);
    // Born 1950 -> RMDs from 73; $1M balance / divisor
    const rmd = usConfig.getMinimumWithdrawal(age, 1000000, 'traditional_ira', 1950);
    if (Math.abs(rmd - 1000000 / divisor) > 0.01) rmdMismatched.push(`${age}`);
  }
  assert(mismatched.length === 0,
    `All 48 divisors (73-120) match Table III${mismatched.length ? ': ' + mismatched.join(', ') : ''}`);
  assert(rmdMismatched.length === 0,
    `RMD = balance / Table III divisor at every age 73-120${rmdMismatched.length ? ': ' + rmdMismatched.join(', ') : ''}`);
  assertApprox(getRMDDivisor(121), 2.0, 0.001, 'Past 120 the divisor stays 2.0');
  assertApprox(getRMDDivisor(72), 0, 0.001, 'No divisor before 73');

  console.log('\n--- MFJ brackets above 22% (taxable income) ---');

  // Cumulative MFJ tax at each bracket top:
  //   $25,600 x 10% = $2,560
  //   + $78,450 x 12% = $9,414 -> $11,974 at $104,050
  //   + $114,200 x 22% = $25,124 -> $37,098 at $218,250
  //   + $198,400 x 24% = $47,616 -> $84,714 at $416,650
  //   + $112,450 x 32% = $35,984 -> $120,698 at $529,100
  //   + $264,550 x 35% = $92,592.50 -> $213,290.50 at $793,650
  // $300k: $37,098 + $81,750 x 24% ($19,620) = $56,718
  assertApprox(calculateFederalIncomeTax(300000, 'married_filing_jointly'), 56718, 0.01,
    'MFJ $300k taxable (24% bracket) = $56,718');
  // $450k: $84,714 + $33,350 x 32% ($10,672) = $95,386
  assertApprox(calculateFederalIncomeTax(450000, 'married_filing_jointly'), 95386, 0.01,
    'MFJ $450k taxable (32% bracket) = $95,386');
  // $600k: $120,698 + $70,900 x 35% ($24,815) = $145,513
  assertApprox(calculateFederalIncomeTax(600000, 'married_filing_jointly'), 145513, 0.01,
    'MFJ $600k taxable (35% bracket) = $145,513');
  // $900k: $213,290.50 + $106,350 x 37% ($39,349.50) = $252,640
  assertApprox(calculateFederalIncomeTax(900000, 'married_filing_jointly'), 252640, 0.01,
    'MFJ $900k taxable (37% bracket) = $252,640');

  console.log('\n--- Single brackets 22%-37% (taxable income) ---');

  // Cumulative single tax at each bracket top:
  //   $12,800 x 10% = $1,280
  //   + $39,225 x 12% = $4,707 -> $5,987 at $52,025
  //   + $57,100 x 22% = $12,562 -> $18,549 at $109,125
  //   + $99,200 x 24% = $23,808 -> $42,357 at $208,325
  //   + $56,225 x 32% = $17,992 -> $60,349 at $264,550
  //   + $396,825 x 35% = $138,888.75 -> $199,237.75 at $661,375
  // $80k: $5,987 + $27,975 x 22% ($6,154.50) = $12,141.50
  assertApprox(calculateFederalIncomeTax(80000, 'single'), 12141.50, 0.01,
    'Single $80k taxable (22% bracket) = $12,141.50');
  // $150k: $18,549 + $40,875 x 24% ($9,810) = $28,359
  assertApprox(calculateFederalIncomeTax(150000, 'single'), 28359, 0.01,
    'Single $150k taxable (24% bracket) = $28,359');
  // $240k: $42,357 + $31,675 x 32% ($10,136) = $52,493
  assertApprox(calculateFederalIncomeTax(240000, 'single'), 52493, 0.01,
    'Single $240k taxable (32% bracket) = $52,493');
  // $400k: $60,349 + $135,450 x 35% ($47,407.50) = $107,756.50
  assertApprox(calculateFederalIncomeTax(400000, 'single'), 107756.50, 0.01,
    'Single $400k taxable (35% bracket) = $107,756.50');
  // $800k: $199,237.75 + $138,625 x 37% ($51,291.25) = $250,529
  assertApprox(calculateFederalIncomeTax(800000, 'single'), 250529, 0.01,
    'Single $800k taxable (37% bracket) = $250,529');

  console.log('\n--- Single capital gains 15% -> 20% boundary ($563,200) ---');

  // Gross ordinary $516,600 - $16,600 deduction = $500,000 taxable; gains
  // stack from there.
  // $63,200 of gains reach the boundary exactly: all at 15% = $9,480
  assertApprox(calculateCapitalGainsTax(63200, 516600, 'single'), 9480, 0.01,
    'Single: gains filling up to $563,200 are all at 15%');
  // $100k of gains: $63,200 x 15% ($9,480) + $36,800 x 20% ($7,360) = $16,840
  assertApprox(calculateCapitalGainsTax(100000, 516600, 'single'), 16840, 0.01,
    'Single: gains straddling $563,200 split 15% / 20%');
  // Ordinary taxable $600k already past the boundary: $10k gains x 20% = $2,000
  assertApprox(calculateCapitalGainsTax(10000, 616600, 'single'), 2000, 0.01,
    'Single: gains above $563,200 taxed at 20%');

  console.log('\n--- Capital gains raise provisional income for SS taxability ---');

  const mfj: Profile = {
    country: 'US', currentAge: 67, retirementAge: 67, lifeExpectancy: 90,
    filingStatus: 'married_filing_jointly', stateTaxRate: 0.05,
  };
  // MFJ $30k SS + $20k ordinary: PI = $20k + $15k = $35k (50% tier)
  //   taxable = min(0.5 x $3,000, $15,000) = $1,500
  assertApprox(usConfig.getTaxableGovernmentBenefits(0, 30000, 20000, mfj), 1500, 0.01,
    'MFJ $30k SS + $20k ordinary: $1,500 of SS taxable');
  // Add $20k gains to other income: PI = $55k (85% tier)
  //   tier1 = min(0.5 x $12,000, $15,000) = $6,000
  //   taxable = min(0.85 x $11,000 + $6,000, 0.85 x $30,000) = $15,350
  assertApprox(usConfig.getTaxableGovernmentBenefits(0, 30000, 40000, mfj), 15350, 0.01,
    'Same plus $20k gains: PI $55k makes $15,350 of SS taxable');

  // Engine: single filer, all-gains brokerage (basis $0), $24k SS stream,
  // 6% of $2M = $120k spending -> $96k withdrawn, all of it gain.
  //   PI = $96,000 + $12,000 = $108,000 > $34k: taxable SS = 85% cap = $20,400
  //   deductions at 67 in 2026: $16,600 + $2,100 + ($6,000 - 6% x ($116,400
  //   - $75,000) = $3,516) = $22,216, all of ordinary income and $1,816 of
  //   gains; ($94,184 - $51,050) x 15% = $6,470.10
  const brokerage: Account = {
    id: 'brk', name: 'Brokerage', type: 'taxable', balance: 2000000, costBasis: 0,
    annualContribution: 0, contributionGrowthRate: 0, returnRate: 0,
  };
  const gainsProfile: Profile = { ...mfj, filingStatus: 'single', stateTaxRate: 0, lifeExpectancy: 68 };
  const gainsAssumptions: Assumptions = { inflationRate: 0, safeWithdrawalRate: 0.06, retirementReturnRate: 0 };
  const gainsStreams: IncomeStream[] = [
    { id: 'ss', name: 'Social Security', monthlyAmount: 2000, startAge: 67, taxTreatment: 'social_security' },
  ];
  const gainsAccum = calculateAccumulation([brokerage], gainsProfile, usConfig);
  const gainsYear = calculateWithdrawals(
    [brokerage], gainsProfile, gainsAssumptions, gainsAccum, usConfig, gainsStreams
  ).yearlyWithdrawals[0];
  assertApprox(gainsYear.withdrawals.brk, 96000, 0.01, 'Engine withdraws $96k of gains');
  assertApprox(gainsYear.federalTax, 6470.10, 0.01,
    'Engine: realized gains push SS to 85% taxable (federal $6,470.10)');

  console.log('\n--- SS thresholds stay frozen while brackets index ---');

  // Today: MFJ $30k SS + $25k other -> PI $40k -> $4,000 taxable (50% tier).
  // ordinary $29,000 < $33,200 deduction -> $0 federal tax.
  const todaySS = usConfig.getTaxableGovernmentBenefits(0, 30000, 25000, mfj);
  assertApprox(todaySS, 4000, 0.01, 'Today: $4,000 of $30k SS taxable');
  assertApprox(usConfig.calculateYearlyTaxes(25000 + todaySS, 0, mfj).federalTax, 0, 0.01,
    'Today: $0 federal tax');
  // Same real income at indexFactor 2: $60k SS + $50k other -> PI $80k,
  // over the unindexed $44k: $6,000 + 0.85 x $36,000 = $36,600 (not $8,000).
  const futureSS = usConfig.getTaxableGovernmentBenefits(0, 60000, 50000, mfj);
  assertApprox(futureSS, 36600, 0.01, 'indexFactor 2: $36,600 of $60k SS taxable (thresholds not doubled)');
  // Brackets do double: ordinary $86,600 - $66,400 deduction = $20,200,
  // all inside the doubled $51,200 10% bracket -> $2,020
  assertApprox(usConfig.calculateYearlyTaxes(50000 + futureSS, 0, mfj, 2).federalTax, 2020, 0.01,
    'indexFactor 2: federal tax $2,020 on the same real income (brackets indexed, SS thresholds not)');

  console.log('\n--- State tax with capital gains (calculateYearlyTaxes) ---');

  // MFJ 5%: ($60,000 ordinary + $40,000 gains - $33,200) x 5% = $3,340
  assertApprox(usConfig.calculateYearlyTaxes(60000, 40000, mfj).regionalTax, 3340, 0.01,
    'MFJ 5%: state tax on ordinary + gains less deduction = $3,340');
  // indexFactor 2: ($120,000 + $80,000 - $66,400) x 5% = $6,680
  assertApprox(usConfig.calculateYearlyTaxes(120000, 80000, mfj, 2).regionalTax, 6680, 0.01,
    'MFJ 5% at indexFactor 2: deduction indexed, state tax $6,680');
  // Single 5%: ordinary $10,000 below the $16,600 deduction, gains $20,000:
  // ($10,000 + $20,000 - $16,600) x 5% = $670
  assertApprox(
    usConfig.calculateYearlyTaxes(10000, 20000, { ...mfj, filingStatus: 'single' }).regionalTax,
    670, 0.01, 'Single 5%: unused deduction offsets gains in the state base ($670)');
}

function testFixedIncomeStreams(): void {
  section('FIXED (NON-INDEXED) INCOME STREAMS');

  const streams: IncomeStream[] = [
    { id: 'ss', name: 'Social Security', monthlyAmount: 2000, startAge: 65, taxTreatment: 'social_security' },
    {
      id: 'pension',
      name: 'Pension',
      monthlyAmount: 1000,
      startAge: 65,
      taxTreatment: 'fully_taxable',
      inflationAdjusted: false,
    },
  ];
  const result = calculateIncomeStreamBenefits(streams, 70, 1.5);
  assertApprox(result.byStream['ss'], 36000, 0.01, 'Indexed stream scales with the price level');
  assertApprox(result.byStream['pension'], 12000, 0.01, 'Fixed stream pays its stated amount');
  assertApprox(result.totalIncome, 48000, 0.01, 'Total is the sum of both');

  const account: Account = {
    id: 'trad',
    name: 'Traditional',
    type: 'traditional_401k',
    balance: 1000000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };
  const profile: Profile = {
    country: 'US',
    region: 'CA',
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 70,
    filingStatus: 'single',
    stateTaxRate: 0,
  };
  const assumptions: Assumptions = { inflationRate: 0.03, safeWithdrawalRate: 0.04, retirementReturnRate: 0 };
  const accum = calculateAccumulation([account], profile, usConfig);
  const withdrawals = calculateWithdrawals([account], profile, assumptions, accum, usConfig, streams);
  const year70 = withdrawals.yearlyWithdrawals.find(y => y.age === 70)!;
  assertApprox(year70.incomeByStream['pension'], 12000, 0.01, 'Engine keeps the pension at $12,000 at 70');
  assertApprox(
    year70.incomeByStream['ss'],
    24000 * Math.pow(1.03, 5),
    0.01,
    'Engine grows Social Security with inflation'
  );
  assertApprox(
    year70.incomeStreamIncome,
    year70.incomeByStream['pension'] + year70.incomeByStream['ss'],
    0.01,
    'Per-stream income adds up to the year total'
  );
}


function testSpendingAmountMode(): void {
  section('SPENDING AMOUNT MODE (AFTER TAX)');

  console.log('\n--- Spending steps ---');
  const stepped: Assumptions = {
    inflationRate: 0,
    safeWithdrawalRate: 0.04,
    retirementReturnRate: 0,
    spendingMode: 'amount',
    annualSpending: 80000,
    spendingSteps: [
      { fromAge: 80, annualSpending: 50000 },
      { fromAge: 72, annualSpending: 62000 },
    ],
  };
  assertApprox(spendingAtAge(stepped, 65), 80000, 0.01, 'Base amount before any step');
  assertApprox(spendingAtAge(stepped, 72), 62000, 0.01, 'First step from its age');
  assertApprox(spendingAtAge(stepped, 85), 50000, 0.01, 'Later step wins, whatever order entered');

  const traditional: Account = {
    id: 'trad',
    name: 'Traditional',
    type: 'traditional_401k',
    balance: 2000000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
  };
  const profile: Profile = {
    country: 'US',
    region: 'CA',
    currentAge: 65,
    retirementAge: 65,
    lifeExpectancy: 85,
    filingStatus: 'single',
    stateTaxRate: 0.05,
  };
  const accum = calculateAccumulation([traditional], profile, usConfig);
  const result = calculateWithdrawals([traditional], profile, stepped, accum, usConfig, []);

  console.log('\n--- Withdrawals cover spending plus their own tax ---');
  const y65 = result.yearlyWithdrawals.find(y => y.age === 65)!;
  assertApprox(y65.targetSpending, 80000, 0.01, 'Target at 65 is the after-tax amount');
  assert(y65.totalTax > 5000, `Traditional withdrawals are taxed (tax $${y65.totalTax.toFixed(0)})`);
  assertApprox(y65.afterTaxIncome, 80000, 1, 'After-tax income equals the spending amount');
  assertApprox(y65.totalWithdrawal, 80000 + y65.totalTax, 1, 'Withdrawal = spending + tax');
  const y72 = result.yearlyWithdrawals.find(y => y.age === 72)!;
  assertApprox(y72.afterTaxIncome, 62000, 1, 'Spending drops to $62,000 at 72');
  assertApprox(
    result.lifetimeTaxesPaid,
    result.yearlyWithdrawals.reduce((sum, y) => sum + y.totalTax, 0),
    1,
    'Lifetime tax counts each year once, not every trial'
  );

  console.log('\n--- Inflation applies from today ---');
  const later = { ...profile, currentAge: 55 };
  const inflated = calculateWithdrawals(
    [traditional],
    later,
    { ...stepped, inflationRate: 0.03, spendingSteps: [] },
    calculateAccumulation([traditional], later, usConfig),
    usConfig,
    []
  );
  assertApprox(
    inflated.yearlyWithdrawals[0].targetSpending,
    80000 * Math.pow(1.03, 10),
    0.01,
    'Spending in today’s dollars is inflated to the retirement year'
  );

  console.log('\n--- Portfolio needed ---');
  const required = calculateRequiredPortfolio([traditional], profile, stepped, accum, usConfig, []);
  assert(required !== null && required > 0, 'A portfolio needed is found');
  if (required !== null) {
    const scaledAccount = { ...traditional, balance: required };
    const atRequired = calculateWithdrawals(
      [scaledAccount],
      profile,
      stepped,
      calculateAccumulation([scaledAccount], profile, usConfig),
      usConfig,
      []
    );
    assert(atRequired.portfolioDepletionAge === null, 'The portfolio needed lasts to life expectancy');
    const short = { ...traditional, balance: required * 0.99 };
    const atShort = calculateWithdrawals(
      [short],
      profile,
      stepped,
      calculateAccumulation([short], profile, usConfig),
      usConfig,
      []
    );
    assert(atShort.portfolioDepletionAge !== null, '1% less runs out before life expectancy');
    // With no return and no inflation the need is the sum of each year's
    // spending plus its tax, so it must exceed the spending alone.
    const spendingOnly = 80000 * 7 + 62000 * 8 + 50000 * 6;
    assert(required > spendingOnly, 'The portfolio needed includes the tax on withdrawals');
  }

  const covered = calculateRequiredPortfolio(
    [traditional],
    profile,
    { ...stepped, annualSpending: 20000, spendingSteps: [] },
    accum,
    usConfig,
    [{ id: 'ss', name: 'Social Security', monthlyAmount: 3000, startAge: 65, taxTreatment: 'social_security' }]
  );
  assertApprox(covered ?? -1, 0, 0.01, 'Income that covers spending needs no portfolio');
  assert(
    calculateRequiredPortfolio([traditional], profile, { ...stepped, spendingMode: 'withdrawalRate' }, accum, usConfig, []) === null,
    'No portfolio needed is computed in the withdrawal-rate mode'
  );
}

function testReturnScenarios(): void {
  section('RETURN SCENARIOS');

  const assumptions: Assumptions = { inflationRate: 0.03, safeWithdrawalRate: 0.04, retirementReturnRate: 0.05 };
  const accounts: Account[] = [
    { id: 'a', name: 'A', type: 'traditional_401k', balance: 100000, annualContribution: 10000, contributionGrowthRate: 0, returnRate: 0.07 },
    { id: 'b', name: 'B', type: 'roth_ira', balance: 50000, annualContribution: 0, contributionGrowthRate: 0, returnRate: 0.01 },
  ];

  assertApprox(returnAdjustment(assumptions, 'conservative'), -0.02, 1e-9, 'Conservative defaults to 2 points lower');
  assertApprox(returnAdjustment(assumptions, 'optimistic'), 0.02, 1e-9, 'Optimistic defaults to 2 points higher');
  assertApprox(
    returnAdjustment({ ...assumptions, conservativeReturnSpread: 0.03 }, 'conservative'),
    -0.03,
    1e-9,
    'Conservative uses the spread you set'
  );

  const expected = applyReturnScenario(accounts, assumptions, 'expected');
  assert(expected.accounts === accounts && expected.assumptions === assumptions, 'Expected leaves the plan as entered');

  const conservative = applyReturnScenario(accounts, assumptions, 'conservative');
  assertApprox(conservative.accounts[0].returnRate, 0.05, 1e-9, 'Account return shifts down 2 points');
  assertApprox(conservative.assumptions.retirementReturnRate, 0.03, 1e-9, 'Retirement return shifts down 2 points');
  assertApprox(accounts[0].returnRate, 0.07, 1e-9, 'The plan itself is not changed');
  assert(
    conservative.assumptions.appliedReturnScenario?.scenario === 'conservative',
    'The adjusted assumptions say which scenario they show'
  );
  assertApprox(
    applyReturnScenario(accounts, { ...assumptions, conservativeReturnSpread: 2 }, 'conservative').accounts[1].returnRate,
    -0.99,
    1e-9,
    'Returns never fall below -99%'
  );

  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 40, retirementAge: 65, lifeExpectancy: 90,
    filingStatus: 'single', stateTaxRate: 0,
  };
  const totalFor = (scenario: 'conservative' | 'expected' | 'optimistic') => {
    const view = applyReturnScenario(accounts, assumptions, scenario);
    return calculateAccumulation(view.accounts, profile, usConfig).totalAtRetirement;
  };
  const low = totalFor('conservative');
  const mid = totalFor('expected');
  const high = totalFor('optimistic');
  assert(low < mid && mid < high, `Portfolio at retirement rises with returns (${low.toFixed(0)} < ${mid.toFixed(0)} < ${high.toFixed(0)})`);
}

function testAlreadyRetiredPlan(): void {
  section('ALREADY-RETIRED PLAN');

  // A retirement age in the past starts the withdrawal phase today, not in
  // past calendar years with spending deflated below today's amount.
  const roth: Account = {
    id: 'roth', name: 'Roth IRA', type: 'roth_ira', balance: 1000000,
    annualContribution: 0, contributionGrowthRate: 0, returnRate: 0.05,
  };
  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 70, retirementAge: 65, lifeExpectancy: 75,
    filingStatus: 'single', stateTaxRate: 0,
  };
  const assumptions: Assumptions = {
    inflationRate: 0.03, safeWithdrawalRate: 0.04, retirementReturnRate: 0.05,
    spendingMode: 'amount', annualSpending: 40000,
  };
  const accum = calculateAccumulation([roth], profile, usConfig);
  const result = calculateWithdrawals([roth], profile, assumptions, accum, usConfig, []);
  const first = result.yearlyWithdrawals[0];
  assert(first.age === 70, `First retirement row is today's age (got ${first.age})`);
  assert(first.year === accum.yearlyBalances[0].year, `First retirement row is this year (got ${first.year})`);
  assertApprox(first.targetSpending, 40000, 0.01, 'First year spends the amount in today’s dollars');
  assert(result.yearlyWithdrawals.length === 6, 'One row per year from 70 to 75');
  assert(effectiveRetirementAge(profile) === 70, 'Effective retirement age is today’s age once retired');
  assert(effectiveRetirementAge({ currentAge: 50, retirementAge: 60 }) === 60, 'Otherwise it is the planned age');
}

function testEmptyPortfolioRetirement(): void {
  section('RETIREMENT WITH NOTHING SAVED');

  // An account with no balance and no contributions projects $0, but the
  // retirement phase still runs: the pension is paid and taxed, and the
  // spending it doesn't cover runs out at once.
  const empty: Account = {
    id: 'empty', name: 'Empty', type: 'traditional_401k', balance: 0,
    annualContribution: 0, contributionGrowthRate: 0, returnRate: 0.05,
  };
  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 60, retirementAge: 65, lifeExpectancy: 80,
    filingStatus: 'single', stateTaxRate: 0,
  };
  const assumptions: Assumptions = {
    inflationRate: 0, safeWithdrawalRate: 0.04, retirementReturnRate: 0.05,
    spendingMode: 'amount', annualSpending: 80000,
  };
  const streams: IncomeStream[] = [
    { id: 'pension', name: 'Pension', monthlyAmount: 5000, startAge: 65, taxTreatment: 'fully_taxable' },
  ];
  const accum = calculateAccumulation([empty], profile, usConfig);
  assertApprox(accum.totalAtRetirement, 0, 0.01, 'Nothing is projected at retirement');
  const result = calculateRetirementPhase([empty], profile, assumptions, accum, usConfig, streams);
  assert(result.yearlyWithdrawals.length === 16, 'Every retirement year is simulated');
  assert(result.portfolioDepletionAge === 65, `Spending above income runs out at retirement (got ${result.portfolioDepletionAge})`);
  const first = result.yearlyWithdrawals[0];
  assertApprox(first.incomeStreamIncome, 60000, 0.01, 'The pension is still paid');
  assert(first.totalTax > 0, `The pension is still taxed (tax $${first.totalTax.toFixed(0)})`);
  assertApprox(first.afterTaxIncome, 60000 - first.totalTax, 0.01, 'After-tax income is the pension less its tax');
  assert(first.spendingShortfall > 0, 'The uncovered spending is a shortfall');
  assert(
    calculateRetirementPhase([], profile, assumptions, accum, usConfig, streams).yearlyWithdrawals.length === 0,
    'No accounts, no retirement phase'
  );
}

function testRequiredPortfolioBounds(): void {
  section('PORTFOLIO NEEDED FAR ABOVE THE PROJECTION');

  // With no return, inflation or tax the need is the spending itself:
  // 26 years (65 to 90) of $40,000. The projection ($500, or nothing) is
  // thousands of times too small, which used to give no answer.
  const roth: Account = {
    id: 'roth', name: 'Roth IRA', type: 'roth_ira', balance: 500,
    annualContribution: 0, contributionGrowthRate: 0, returnRate: 0,
  };
  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 60, retirementAge: 65, lifeExpectancy: 90,
    filingStatus: 'single', stateTaxRate: 0,
  };
  const assumptions: Assumptions = {
    inflationRate: 0, safeWithdrawalRate: 0.04, retirementReturnRate: 0,
    spendingMode: 'amount', annualSpending: 40000,
  };
  const required = (account: Account) =>
    calculateRequiredPortfolio([account], profile, assumptions, calculateAccumulation([account], profile, usConfig), usConfig, []);
  assertApprox(required(roth) ?? -1, 1040000, 1040000 * 0.001, 'A tiny projection still gets an answer');
  assertApprox(required({ ...roth, balance: 0 }) ?? -1, 1040000, 1040000 * 0.001, 'A $0 projection still gets an answer');

  // With several empty accounts the need is split equally between them.
  const pair: Account[] = [
    { ...roth, balance: 0 },
    { ...roth, id: 'roth2', balance: 0 },
  ];
  const pairNeed = calculateRequiredPortfolio(pair, profile, assumptions, calculateAccumulation(pair, profile, usConfig), usConfig, []);
  assertApprox(pairNeed ?? -1, 1040000, 1040000 * 0.001, 'Several empty accounts still get an answer');

  // Far below the projection: $2,000 a year needs $52,000 against a $60M
  // projection. The search's precision is relative to the answer, not the
  // projection, so it is still within 0.1%.
  const large = { ...roth, balance: 60000000 };
  const smallNeed = calculateRequiredPortfolio(
    [large], profile, { ...assumptions, annualSpending: 2000 }, calculateAccumulation([large], profile, usConfig), usConfig, []
  );
  assertApprox(smallNeed ?? -1, 52000, 52, 'A need far below the projection is found to within 0.1%');

  // A return of -100% empties the portfolio after the first year, whatever
  // its size: no portfolio lasts.
  assert(
    calculateRequiredPortfolio([roth], profile, { ...assumptions, retirementReturnRate: -1 }, calculateAccumulation([roth], profile, usConfig), usConfig, []) === null,
    'A plan no portfolio can meet has no answer'
  );
}

function testPlanFixes(): void {
  section('WHAT WOULD MAKE A PLAN LAST');

  // No return, inflation or tax, so each answer is plain arithmetic. $500,000
  // plus $10,000 a year from 60 is $550,000 at 65, and 65 to 90 is 26 years.
  const roth: Account = {
    id: 'roth', name: 'Roth IRA', type: 'roth_ira', balance: 500000,
    annualContribution: 10000, contributionGrowthRate: 0, returnRate: 0,
  };
  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 60, retirementAge: 65, lifeExpectancy: 90,
    filingStatus: 'single', stateTaxRate: 0,
  };
  const plan = (assumptions: Partial<Assumptions>, changes: Partial<PlanInputs> = {}): PlanInputs => ({
    accounts: [roth], profile, incomeStreams: [], country: 'US', countryConfig: usConfig, scenario: 'expected',
    assumptions: {
      inflationRate: 0, safeWithdrawalRate: 0.04, retirementReturnRate: 0, spendingMode: 'amount', ...assumptions,
    },
    ...changes,
  });

  const short = calculatePlanFixes(plan({ annualSpending: 25000 }));
  assert(short?.lasts === false, '$25,000 a year from $550,000 is short');
  // $580,000 at 68 covers 23 years ($575,000); $570,000 at 67 not 24 ($600,000).
  assert(short?.retirementAge?.value === 68, `Retire at 68 (got ${short?.retirementAge?.value})`);
  // $100,000 short over 60 months: $1,666.67, up to the next $10.
  assert(short?.extraMonthlySavings?.value === 1670, `Save $1,670 a month (got ${short?.extraMonthlySavings?.value})`);
  // $550,000 / 26 = $21,153, down to $100.
  assert(short?.annualSpending?.value === 21100, `Spend $21,100 (got ${short?.annualSpending?.value})`);
  assert(short?.withdrawalRate === undefined, 'No withdrawal rate in the amount mode');

  const ahead = calculatePlanFixes(plan({ annualSpending: 20000 }));
  assert(ahead?.lasts === true, '$20,000 a year lasts');
  // $540,000 at 64 covers 27 years exactly; $530,000 at 63 not 28 ($560,000).
  assert(ahead?.retirementAge?.value === 64, `Retire as early as 64 (got ${ahead?.retirementAge?.value})`);
  assert(ahead?.annualSpending?.value === 21100, `Spend up to $21,100 (got ${ahead?.annualSpending?.value})`);
  assert(ahead?.extraMonthlySavings === undefined, 'No extra savings for a plan that lasts');

  // Half the spending from 78: 13 years at each, 19.5 years' worth in all.
  const stepped = calculatePlanFixes(
    plan({ annualSpending: 40000, spendingSteps: [{ fromAge: 78, annualSpending: 20000 }] })
  );
  assert(stepped?.annualSpending?.value === 28200, `Later changes scale too: $28,200 (got ${stepped?.annualSpending?.value})`);

  // % of portfolio: 1/26 = 3.85%, down to 3.8%. Retiring at 66 makes it 25
  // years, which 4% covers exactly.
  const rate = calculatePlanFixes(plan({ spendingMode: 'withdrawalRate' }));
  assertApprox(rate?.withdrawalRate?.value ?? -1, 0.038, 1e-9, 'Highest withdrawal rate is 3.8%');
  assert(rate?.retirementAge?.value === 66, `4% lasts from 66 (got ${rate?.retirementAge?.value})`);
  assert(rate?.extraMonthlySavings === undefined, 'Extra savings are not solved for with a percentage');
  const lowRate = calculatePlanFixes(plan({ spendingMode: 'withdrawalRate', safeWithdrawalRate: 0.03 }));
  assert(lowRate?.lasts === true && lowRate.retirementAge === undefined, 'No earlier age for a percentage that lasts');

  // Already retired: only spending can change.
  const retired = calculatePlanFixes(
    plan({ annualSpending: 25000 }, { profile: { ...profile, currentAge: 70 } })
  );
  assert(retired?.retirementAge === undefined && retired?.extraMonthlySavings === undefined, 'Retired: no age or savings');
  assert(retired?.annualSpending?.value === 23800, `Retired: $500,000 / 21 is $23,800 (got ${retired?.annualSpending?.value})`);

  // A return of -100% loses everything each year: nothing but spending
  // nothing works.
  const hopeless = calculatePlanFixes(plan({ annualSpending: 25000, retirementReturnRate: -1 }));
  assert(hopeless?.extraMonthlySavings?.value === null, 'No savings make a -100% return last');
  assert(hopeless?.annualSpending?.value === 0, 'Only spending nothing lasts at -100%');

  assert(calculatePlanFixes(plan({ annualSpending: 1 }, { accounts: [] })) === null, 'No accounts: no answers');
  assert(
    calculatePlanFixes(plan({ annualSpending: 1 }, { profile: { ...profile, lifeExpectancy: 65 } })) === null,
    'No years of retirement: no answers'
  );

  // What the page says: only changes that are open to the plan get a row.
  const text = (inputs: PlanInputs) => {
    const { profile, assumptions, country, countryConfig, scenario } = inputs;
    const shown = resolvePlanInputs(inputs.accounts, profile, assumptions, countryConfig, scenario);
    return describePlanFixes(calculatePlanFixes(inputs)!, profile, shown.assumptions, country);
  };
  const labels = (inputs: PlanInputs) => text(inputs).rows.map(row => row.label).join(', ');
  const at = (changes: Partial<Profile>) => ({ profile: { ...profile, ...changes } });

  // $540,000 at 64 would have to cover 27 years: $20,000. Any more and 65 is
  // the earliest age, so only spending has room.
  const noEarlier = plan({ annualSpending: 20500 });
  assert(labels(noEarlier) === 'Spend more', `No earlier age: no row for it (got ${labels(noEarlier)})`);
  assert(
    text(noEarlier).caption!.startsWith('Age 65 is already the earliest you could retire.'),
    `A comment says so instead (got "${text(noEarlier).caption}")`
  );
  // $540,000 / 27 exactly: 64 works, and $21,100 is still $1,100 more.
  assert(labels(plan({ annualSpending: 20000 })) === 'Retire earlier, Spend more', 'Room for both: both rows');
  // $21,150 of a possible $21,153.
  const tight = text(plan({ annualSpending: 21150 }));
  assert(tight.rows.length === 0 && tight.empty!.startsWith('Your money lasts through age 90.'), 'No room at all: a sentence, no rows');
  assert(
    tight.empty!.includes('Age 65 is already the earliest') && tight.empty!.includes('Your spending is already about the most'),
    `It says both are at their limit (got "${tight.empty}")`
  );
  // $500,000 over 21 years is $23,809: retired, only spending could change.
  const retiredTight = text(plan({ annualSpending: 23800 }, at({ currentAge: 70 })));
  assert(
    retiredTight.rows.length === 0 && !retiredTight.empty!.includes('retire'),
    'Already retired with no room: nothing about retiring'
  );

  // Percentages: 3.8% is the most that lasts (1/26).
  const percent = (rate: number, changes: Partial<PlanInputs> = {}) =>
    text(plan({ spendingMode: 'withdrawalRate', safeWithdrawalRate: rate }, changes));
  assert(percent(0.038).rows.length === 0, 'A withdrawal rate with no room gets no row');
  // $550,000 at 3.8% is $20,900 and at 3% is $16,500, with no tax to take off;
  // shown to the $1,000, the answer rounded down.
  const room = percent(0.03);
  assert(room.rows[0]?.value === 'About $20,000 a year', `One with room does, in dollars (got "${room.rows[0]?.value}")`);
  assert(room.rows[0]?.lead === 'Up to about $20,000 a year', `Alone, it is a line of its own (got "${room.rows[0]?.lead}")`);
  assert(
    room.rows[0]?.note.startsWith('A 3.8% withdrawal rate, the highest that lasts, against about $17,000 (3.0%) now.'),
    `The rate to enter and today's figures follow (got "${room.rows[0]?.note}")`
  );
  assert(room.title === 'How much more you could spend', `A single answer names itself in the title (got "${room.title}")`);
  assert(room.warning!.startsWith('This is the limit, not a target'), 'The limit is not a target');
  assert(room.nextStep!.question.includes('how early you could retire'), 'Working: how to see an earlier age');
  const retiredRoom = percent(0.03, at({ currentAge: 70 }));
  assert(
    retiredRoom.nextStep === undefined && retiredRoom.caption === undefined,
    'Already retired: no advice about when to retire'
  );
  assert(rate?.withdrawalRate?.spending === 20900 && rate.withdrawalRate.plannedSpending === 22000,
    `The solver gives the spending at its answer and as planned (got ${rate?.withdrawalRate?.spending}, ${rate?.withdrawalRate?.plannedSpending})`);
  // Short at 4%: a later age and a lower rate, so the table stays.
  const shortRate = percent(0.04);
  assert(shortRate.title === 'What would make it last' && shortRate.warning === undefined, 'A short plan gets no limit warning');
  assert(shortRate.rows.map(row => row.value).join(', ') === 'Age 66, About $20,000 a year', `Short: dollars too (got ${shortRate.rows.map(row => row.value).join(', ')})`);
  assert(text(plan({ annualSpending: 20000 })).title === 'How much room you have', 'Several answers keep the general title');
  assert(text(plan({ annualSpending: 20000 })).warning!.startsWith('These are limits, not targets'), 'Several limits');
  assert(text(noEarlier).rows[0].lead === 'Up to $21,100 a year', 'An amount is exact, not "about"');
  const top = percent(0.1, at({ currentAge: 88 }));
  assert(top.rows.length === 0 && top.empty!.includes('already the highest you can enter'),
    'At the highest rate the form takes, it does not claim more would fail');
  assert(percent(0.04, at({ currentAge: 88 })).rows[0]?.note.includes('you can enter'),
    'Room up to the highest rate says the form stops there');

  // Changes that can't make a short plan last are named, not given rows.
  const lost = text(plan({ annualSpending: 25000, retirementReturnRate: -1 }));
  assert(!lost.rows.some(row => row.value.includes('$0') || row.value.includes('Not enough')), 'No row for an answer of nothing');
  // Planned for the last possible year, there is no later age to try.
  const last = calculatePlanFixes(plan({ annualSpending: 600000 }, at({ retirementAge: 89 })));
  assert(last?.lasts === false && last.retirementAge === undefined, 'No later age to try: none reported');

  // A spending change at 64 is ignored while retiring at 65, not at 64.
  const joins = text(plan({ annualSpending: 10000, spendingSteps: [{ fromAge: 64, annualSpending: 12000 }] }));
  assert(joins.rows[0]?.note.includes('at 64, not used now, would apply'), 'Retiring earlier says which spending change starts to apply');
  // The savings note quotes the return the scenario on screen uses.
  const conservative = text(plan({ annualSpending: 25000 }, { scenario: 'conservative' }));
  assert(conservative.rows.some(row => row.note.includes('returning -2.0% a year')), 'Savings return follows the scenario');
  const nearly = text(plan({ annualSpending: 21180 }));
  assert(nearly.rows.some(row => row.note.includes('(less than 1%)')), 'A small change is not called 0%');
}

function testEarlyAccessOrder(): void {
  section('EARLY ACCESS: PENALTY-FREE ACCOUNTS FIRST');

  // Retired at 50 with nothing available yet: the 401(k) opens at 60 (its
  // default, the penalty-free age) and the Roth IRA at 55. Before 55 the
  // spending must come from an account before its start age, and the Roth
  // carries no penalty while the 401(k) carries 10%.
  const accounts: Account[] = [
    { id: 'k', name: '401(k)', type: 'traditional_401k', balance: 1000000, annualContribution: 0, contributionGrowthRate: 0, returnRate: 0 },
    { id: 'r', name: 'Roth IRA', type: 'roth_ira', balance: 1000000, annualContribution: 0, contributionGrowthRate: 0, returnRate: 0, withdrawalRules: { startAge: 55 } },
  ];
  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 50, retirementAge: 50, lifeExpectancy: 80,
    filingStatus: 'single', stateTaxRate: 0,
  };
  const assumptions: Assumptions = {
    inflationRate: 0, safeWithdrawalRate: 0.04, retirementReturnRate: 0,
    spendingMode: 'amount', annualSpending: 50000,
  };
  const result = calculateWithdrawals(accounts, profile, assumptions, calculateAccumulation(accounts, profile, usConfig), usConfig, []);
  const y50 = result.yearlyWithdrawals[0];
  assertApprox(y50.withdrawals['r'], 50000, 1, 'The Roth IRA is drawn early, tax- and penalty-free');
  assertApprox(y50.withdrawals['k'], 0, 0.01, 'The 401(k) is left alone');
  assertApprox(y50.totalPenalties, 0, 0.01, 'No early-withdrawal penalty');
  const penalties = result.yearlyWithdrawals.reduce((sum, y) => sum + y.totalPenalties, 0);
  assertApprox(penalties, 0, 0.01, 'No penalty in any year');
}

function testDepletionMeansShortfall(): void {
  section('RUNNING OUT MEANS FALLING SHORT');

  // 10% of the portfolio is spent for ten years (60–69), emptying it, and
  // from 70 Social Security covers all of the spending. Spending is never
  // short, so the plan does not run out, though the account is empty.
  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 60, retirementAge: 60, lifeExpectancy: 75,
    filingStatus: 'single', stateTaxRate: 0,
  };
  const assumptions: Assumptions = { inflationRate: 0, safeWithdrawalRate: 0.1, retirementReturnRate: 0 };
  const ss: IncomeStream[] = [
    { id: 'ss', name: 'Social Security', monthlyAmount: 1000, startAge: 70, taxTreatment: 'social_security' },
  ];
  const run = (balance: number, streams: IncomeStream[]) => {
    const roth: Account = {
      id: 'roth', name: 'Roth IRA', type: 'roth_ira', balance,
      annualContribution: 0, contributionGrowthRate: 0, returnRate: 0,
    };
    return calculateWithdrawals([roth], profile, assumptions, calculateAccumulation([roth], profile, usConfig), usConfig, streams);
  };
  const covered = run(100000, ss);
  assert(covered.portfolioDepletionAge === null, `Income covering spending once the account is empty is not running out (got ${covered.portfolioDepletionAge})`);
  assert(covered.accountDepletionAges['roth'] === 69, 'The account itself is empty at 69');
  assert(covered.yearlyWithdrawals.every(y => y.spendingShortfall === 0), 'No year is short');

  // An awkward balance leaves floating-point residue (about 3e-11) short in
  // the last year drawn: rounding, not running out a year early.
  const residue = run(77777.7, ss);
  assert(residue.portfolioDepletionAge === null, `Sub-dollar residue is not running out (got ${residue.portfolioDepletionAge})`);
  assert(residue.yearlyWithdrawals.every(y => y.spendingShortfall === 0), 'Sub-dollar shortfalls are recorded as none');

  // Without the income, the first short year is when it runs out.
  const short = run(100000, []);
  assert(short.portfolioDepletionAge === 70, `Spending with nothing to draw runs out at 70 (got ${short.portfolioDepletionAge})`);
  assertApprox(short.yearlyWithdrawals.find(y => y.age === 70)!.spendingShortfall, 10000, 0.01, 'The shortfall is the spending');
}

function testRMDFromLateStartAccounts(): void {
  section('RMDS FROM ACCOUNTS SET TO START LATER');

  // An imported plan can set a traditional account to start after the RMD
  // age. The RMD covers every traditional balance, so that account must be
  // drawn from the RMD age anyway, or the RMD goes unmet.
  const accounts: Account[] = [
    { id: 't1', name: 'IRA 1', type: 'traditional_ira', balance: 1000000, annualContribution: 0, contributionGrowthRate: 0, returnRate: 0, withdrawalRules: { startAge: 80 } },
    { id: 't2', name: 'IRA 2', type: 'traditional_ira', balance: 100000, annualContribution: 0, contributionGrowthRate: 0, returnRate: 0 },
  ];
  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 74, retirementAge: 74, lifeExpectancy: 85,
    filingStatus: 'single', stateTaxRate: 0,
  };
  const assumptions: Assumptions = { inflationRate: 0, safeWithdrawalRate: 0.01, retirementReturnRate: 0 };
  const result = calculateWithdrawals(accounts, profile, assumptions, calculateAccumulation(accounts, profile, usConfig), usConfig, []);
  const y74 = result.yearlyWithdrawals[0];
  // Age 74 today means born before 1960, so RMDs started at 73.
  assert(y74.rmdAmount > 1100000 / 30, `An RMD is due on both IRAs (RMD $${y74.rmdAmount.toFixed(0)})`);
  assert(y74.totalWithdrawal >= y74.rmdAmount - 0.01, `The whole RMD is taken ($${y74.totalWithdrawal.toFixed(0)} of $${y74.rmdAmount.toFixed(0)})`);
  assert(y74.withdrawals['t1'] > 0, 'The late-start IRA is drawn for its RMD');
  assert(
    result.yearlyWithdrawals.every(y => y.totalWithdrawal >= y.rmdAmount - 0.01),
    'Every year’s RMD is met'
  );
}

function testTaxTableYear(): void {
  section('TAX TABLES INDEXED FROM THEIR OWN YEAR');

  // The tests pin today to 2026, a year before the 2027 tax tables. With 3%
  // inflation, 2026's brackets are the 2027 ones divided by 1.03, and 2027's
  // are the tables as published.
  const traditional: Account = {
    id: 'trad', name: '401(k)', type: 'traditional_401k', balance: 2000000,
    annualContribution: 0, contributionGrowthRate: 0, returnRate: 0,
  };
  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 65, retirementAge: 65, lifeExpectancy: 67,
    filingStatus: 'single', stateTaxRate: 0,
  };
  const assumptions: Assumptions = { inflationRate: 0.03, safeWithdrawalRate: 0.04, retirementReturnRate: 0 };
  const run = () => calculateWithdrawals(
    [traditional], profile, assumptions, calculateAccumulation([traditional], profile, usConfig), usConfig, []
  );
  const [y2026, y2027] = run().yearlyWithdrawals;
  assert(y2026.year === 2026 && y2027.year === 2027, 'Rows follow the pinned year');
  // At 65 the deductions also hold $2,100 (indexed) and the senior deduction
  // (not indexed): $6,000 - 6% of income over $75,000.
  assertApprox(y2026.federalTax, calculateTotalFederalTax(80000, 0, 'single', 1 / 1.03, 2100 / 1.03 + 5700), 0.01, '2026 tax uses the 2027 brackets deflated one year');
  assertApprox(y2027.federalTax, calculateTotalFederalTax(80000 * 1.03, 0, 'single', 1, 2100 + 5556), 0.01, '2027 tax uses the 2027 brackets as published');

  // The spending multiplier stays based on today: 2026 spends the
  // withdrawal rate's amount, undeflated.
  assertApprox(y2026.targetSpending, 80000, 0.01, 'Spending is in today’s dollars, not the tables’');

  // Plans made in a later year index the tables further.
  pinCurrentYear(2030);
  const later = run().yearlyWithdrawals[0];
  pinCurrentYear(2026);
  assert(later.year === 2030, 'The first row is the pinned year');
  assertApprox(later.federalTax, calculateTotalFederalTax(80000, 0, 'single', Math.pow(1.03, 3), 2100 * Math.pow(1.03, 3)), 0.01, '2030 tax indexes the 2027 brackets three years');

  // Contribution limits are 2027 amounts too: $25,500 is 2027's 401(k)
  // limit, so in 2026 (limit $25,500 / 1.03) it is over.
  const saver: Account = { ...traditional, balance: 0, annualContribution: 25500 };
  const working: Profile = { ...profile, currentAge: 45 };
  const issues = checkContributionLimits([saver], calculateAccumulation([saver], working, usConfig), 0.03);
  assert(issues.length === 1 && issues[0].firstAge === 45, '2027’s limit contributed in 2026 is over 2026’s limit');
  assertApprox(issues[0].limit, 25500 / 1.03, 0.01, 'The limit shown is 2026’s, in today’s dollars');
}

function testGrossUpAtHighMarginalRates(): void {
  section('SPENDING AMOUNT AT VERY HIGH MARGINAL RATES');

  // Before 60 the only account is a 401(k) drawn early: each extra dollar
  // pays the 10% penalty, 13.3% state tax and federal tax on itself and on
  // the Social Security it makes taxable. The tax-on-tax loop shrinks too
  // slowly at that rate and used to stop about $2 short.
  const k: Account = {
    id: 'k', name: '401(k)', type: 'traditional_401k', balance: 2000000,
    annualContribution: 0, contributionGrowthRate: 0, returnRate: 0.05,
  };
  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 50, retirementAge: 50, lifeExpectancy: 70,
    filingStatus: 'single', stateTaxRate: 0.133,
  };
  const assumptions: Assumptions = {
    inflationRate: 0.03, safeWithdrawalRate: 0.04, retirementReturnRate: 0.05,
    spendingMode: 'amount', annualSpending: 60000,
  };
  const ss: IncomeStream[] = [
    { id: 'ss', name: 'Social Security', monthlyAmount: 3000, startAge: 50, taxTreatment: 'social_security' },
  ];
  const result = calculateWithdrawals([k], profile, assumptions, calculateAccumulation([k], profile, usConfig), usConfig, ss);
  const worst = result.yearlyWithdrawals.reduce(
    (max, y) => Math.max(max, Math.abs(y.afterTaxIncome - y.targetSpending)),
    0
  );
  assert(worst < 0.5, `After-tax income meets the spending amount every year (worst gap $${worst.toFixed(2)})`);
  const y52 = result.yearlyWithdrawals.find(y => y.age === 52)!;
  assert(y52.totalPenalties > 0, 'The early 401(k) withdrawal is penalized');
  assertApprox(y52.afterTaxIncome, 60000 * Math.pow(1.03, 2), 0.5, 'Age 52 spends its amount after tax');
}

function testEmployerSubAccountStartAge(): void {
  section('ROTH 401(K) EMPLOYER BALANCE START AGE');

  const roth: Account = {
    id: 'roth401k', name: 'Roth 401(k)', type: 'roth_401k', balance: 50000,
    annualContribution: 0, contributionGrowthRate: 0, returnRate: 0,
    employer: { flatPercent: 0.03, matchTiers: [] },
  };
  const subFor = (account: Account) => withEmployerSubAccounts([account])[1];

  // No age chosen: the pre-tax balance has none either, so it gets a
  // traditional 401(k)'s default, the penalty-free age, not the Roth's.
  const unset = subFor(roth);
  assert(unset.withdrawalRules === undefined, 'No start age chosen, none copied');
  const birthYear = 2026 - 50;
  assert(getDefaultWithdrawalAge(unset, 50, usConfig, birthYear) === 60, 'It defaults to 60 like any traditional 401(k)');
  assert(getDefaultWithdrawalAge(roth, 50, usConfig, birthYear) === 50, 'The Roth 401(k) itself defaults to retirement');

  // A chosen age past the penalty-free age applies to the whole plan.
  assert(subFor({ ...roth, withdrawalRules: { startAge: 65 } }).withdrawalRules?.startAge === 65, 'A chosen 65 is shared');
  // An earlier one would draw the pre-tax money with the penalty: not copied.
  assert(subFor({ ...roth, withdrawalRules: { startAge: 55 } }).withdrawalRules === undefined, 'A chosen 55 is not copied');

  // Retiring at 50 with the Roth set to start then (as plans saved its
  // default age): before 60 only the Roth is drawn, so no penalty is paid.
  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 40, retirementAge: 50, lifeExpectancy: 70,
    filingStatus: 'single', stateTaxRate: 0, salary: 100000, salaryGrowthRate: 0,
  };
  const expanded = withEmployerSubAccounts([{ ...roth, withdrawalRules: { startAge: 50 } }]);
  const assumptions: Assumptions = {
    inflationRate: 0, safeWithdrawalRate: 0.04, retirementReturnRate: 0,
    spendingMode: 'amount', annualSpending: 5000,
  };
  const result = calculateWithdrawals(expanded, profile, assumptions, calculateAccumulation(expanded, profile, usConfig), usConfig, []);
  const early = result.yearlyWithdrawals.filter(y => y.age < 60);
  assert(early.every(y => (y.withdrawals[employerSubAccountId('roth401k')] ?? 0) === 0), 'The employer balance waits until 60');
  assertApprox(early.reduce((sum, y) => sum + y.totalPenalties, 0), 0, 0.01, 'No early-withdrawal penalty');
}

function testIncomeStreamEndAgeZero(): void {
  section('INCOME STREAM END AGE OF ZERO');

  // Only a missing end age means lifelong; an end age of 0 has ended.
  const stream: IncomeStream = {
    id: 'p', name: 'Pension', monthlyAmount: 1000, startAge: 0, endAge: 0, taxTreatment: 'fully_taxable',
  };
  assert(!isStreamActive(stream, 65), 'An end age of 0 is not lifelong');
  assertApprox(calculateIncomeStreamBenefits([stream], 65).totalIncome, 0, 0.01, 'It pays nothing at 65');
  assert(isStreamActive({ ...stream, endAge: undefined }, 65), 'No end age is lifelong');
}

function testRoth401kEmployerMoney(): void {
  section('ROTH 401(K) EMPLOYER MONEY');

  const roth: Account = {
    id: 'roth401k',
    name: 'Roth 401(k)',
    type: 'roth_401k',
    balance: 50000,
    annualContribution: 0,
    contributionGrowthRate: 0,
    returnRate: 0,
    contributionMode: 'salaryPercent',
    contributionPercent: 0.06,
    employer: { flatPercent: 0.03, matchTiers: [{ rate: 1, upToPercent: 0.06 }] },
    withdrawalRules: { startAge: 60 },
  };
  const subId = employerSubAccountId('roth401k');

  const expanded = withEmployerSubAccounts([roth]);
  assert(expanded.length === 2 && expanded[1].id === subId, 'A Roth 401(k) with employer money gets a pre-tax balance');
  assert(expanded[1].type === 'traditional_401k' && expanded[1].balance === 0, 'The employer balance is traditional and starts empty');
  assert(expanded[1].withdrawalRules?.startAge === 60, 'It shares the Roth account’s withdrawal age');
  assert(withEmployerSubAccounts([{ ...roth, employerContributionsRoth: true }]).length === 1, 'Roth employer contributions add no balance');
  assert(withEmployerSubAccounts([{ ...roth, type: 'traditional_401k' }]).length === 1, 'Traditional 401(k)s are unchanged');
  assert(withEmployerSubAccounts([{ ...roth, employer: undefined }]).length === 1, 'No employer money, no extra balance');

  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 60, retirementAge: 62, lifeExpectancy: 80,
    filingStatus: 'single', stateTaxRate: 0, salary: 100000, salaryGrowthRate: 0,
  };
  const accum = calculateAccumulation(expanded, profile, usConfig);
  const year0 = accum.yearlyBalances[0];
  assertApprox(year0.contributions['roth401k'], 6000, 0.01, 'Your 6% goes to the Roth account');
  assertApprox(year0.employerContributions['roth401k'], 0, 0.01, 'No employer money in the Roth account');
  assertApprox(year0.employerContributions[subId], 9000, 0.01, 'The employer’s 9% goes to the pre-tax balance');
  assertApprox(accum.finalBalances[subId], 18000, 0.01, 'Two years of employer money build the pre-tax balance');
  assertApprox(accum.finalBalances['roth401k'], 62000, 0.01, 'The Roth balance grows only by your contributions');

  const limits = checkContributionLimits(
    expanded.map(a => (a.id === 'roth401k' ? { ...a, contributionPercent: 0.24 } : a)),
    calculateAccumulation(
      expanded.map(a => (a.id === 'roth401k' ? { ...a, contributionPercent: 0.24 } : a)),
      { ...profile, salary: 300000 },
      usConfig
    ),
    0
  );
  assert(
    limits.some(issue => issue.kind === 'annualAdditions'),
    'Employer money in the pre-tax balance counts toward the 415(c) total'
  );

  // A longer career so the employer balance is large enough to be taxed
  // above the standard deduction once withdrawn.
  const career: Profile = { ...profile, currentAge: 40, salary: 200000 };
  const assumptions: Assumptions = { inflationRate: 0, safeWithdrawalRate: 0.04, retirementReturnRate: 0 };
  const pretaxRun = calculateWithdrawals(
    expanded,
    career,
    assumptions,
    calculateAccumulation(expanded, career, usConfig),
    usConfig,
    []
  );
  const rothOnly = [{ ...roth, employerContributionsRoth: true }];
  const rothRun = calculateWithdrawals(
    rothOnly,
    career,
    assumptions,
    calculateAccumulation(rothOnly, career, usConfig),
    usConfig,
    []
  );
  assert(
    pretaxRun.lifetimeTaxesPaid > rothRun.lifetimeTaxesPaid,
    'Pre-tax employer money is taxed when withdrawn; Roth employer money is not'
  );
}

function testCoupleAccountSettings(): void {
  section('COUPLES: PER-ACCOUNT SALARY, END AGE AND LIMITS');

  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 40, retirementAge: 45, lifeExpectancy: 90,
    filingStatus: 'married_filing_jointly', stateTaxRate: 0,
  };
  const base = (id: string, extra: Partial<Account> = {}): Account => ({
    id, name: id, type: 'traditional_401k', balance: 0, annualContribution: 0,
    contributionGrowthRate: 0, returnRate: 0, ...extra,
  });
  const percentOfPay: Partial<Account> = {
    contributionMode: 'salaryPercent',
    contributionPercent: 0.06,
    employer: { flatPercent: 0, matchTiers: [{ rate: 0.5, upToPercent: 0.06 }] },
  };

  console.log('\n--- Salary for one account ---');
  const spouse401k = base('spouse', { ...percentOfPay, salary: 90000, salaryGrowthRate: 0.1 });
  const noProfileSalary = calculateAccumulation([spouse401k], profile, usConfig).yearlyBalances;
  assertApprox(noProfileSalary[0].contributions['spouse'], 5400, 0.01, '6% of the account’s $90,000 with no profile salary');
  assertApprox(noProfileSalary[0].employerContributions['spouse'], 2700, 0.01, 'The match uses the account’s salary');
  assertApprox(noProfileSalary[1].contributions['spouse'], 5940, 0.01, 'The account’s own raise applies');
  assertApprox(noProfileSalary[0].salary, 0, 0.01, 'The row’s salary stays the profile’s');

  const mine = base('mine', percentOfPay);
  const both = calculateAccumulation(
    [mine, spouse401k],
    { ...profile, salary: 200000, salaryGrowthRate: 0 },
    usConfig
  ).yearlyBalances;
  assertApprox(both[0].contributions['mine'], 12000, 0.01, 'An account without its own salary uses the profile’s');
  assertApprox(both[0].contributions['spouse'], 5400, 0.01, 'The spouse’s account still uses its own');
  const inheritsRaise = calculateAccumulation(
    [base('s', { ...percentOfPay, salary: 100000 })],
    { ...profile, salary: 200000, salaryGrowthRate: 0.05 },
    usConfig
  ).yearlyBalances;
  assertApprox(inheritsRaise[1].contributions['s'], 6300, 0.01, 'With no raise of its own, the account’s salary grows by the profile’s');

  console.log('\n--- Contributions end before retirement ---');
  const ending = base('ending', {
    annualContribution: 10000, employerMatchPercent: 0.5, employerMatchLimit: 3000, contributionEndAge: 42,
  });
  const ended = calculateAccumulation([ending], profile, usConfig);
  assertApprox(ended.yearlyBalances[1].contributions['ending'], 10000, 0.01, 'Contributing at 41');
  assertApprox(ended.yearlyBalances[2].contributions['ending'], 0, 0.01, 'Nothing from 42');
  assertApprox(ended.yearlyBalances[2].employerContributions['ending'], 0, 0.01, 'The employer stops too');
  assertApprox(ended.totalAtRetirement, 26000, 0.01, 'Two years of $13,000, then no more');
  const late = calculateAccumulation([{ ...ending, contributionEndAge: 70 }], profile, usConfig);
  assertApprox(late.totalAtRetirement, 65000, 0.01, 'An end age past retirement changes nothing');
  const unset = calculateAccumulation([{ ...ending, contributionEndAge: undefined }], profile, usConfig);
  assertApprox(unset.totalAtRetirement, 65000, 0.01, 'No end age contributes to retirement');

  const roth = base('roth', {
    type: 'roth_401k', ...percentOfPay, salary: 100000, salaryGrowthRate: 0, contributionEndAge: 42, spouse: true,
  });
  const expanded = withEmployerSubAccounts([roth]);
  const subId = employerSubAccountId('roth');
  const rothRun = calculateAccumulation(expanded, profile, usConfig);
  assertApprox(rothRun.finalBalances[subId], 6000, 0.01, 'A Roth 401(k)’s pre-tax employer balance stops with it');
  assert(expanded[1].spouse === true, 'The generated employer balance belongs to the same person');

  console.log('\n--- Limits per person ---');
  const check = (accounts: Account[], p: Profile = profile) =>
    checkContributionLimits(accounts, calculateAccumulation(accounts, p, usConfig), 0);
  const two401ks = [base('a', { annualContribution: 24500 }), base('b', { annualContribution: 24500 })];
  assert(check(two401ks).length === 1, 'Two full 401(k)s for one person are over the limit');
  assert(
    check([two401ks[0], { ...two401ks[1], spouse: true }]).length === 0,
    'Marked as a spouse’s, each is within its own limit'
  );
  const spouseOver = check([two401ks[0], { ...two401ks[1], annualContribution: 30000, spouse: true }]);
  assert(
    spouseOver.length === 1 && spouseOver[0].accountIds.join() === 'b' && spouseOver[0].message.includes('spouse'),
    'A spouse over their own limit is flagged as the spouse'
  );
  const iras = [
    base('i1', { type: 'roth_ira', annualContribution: 7500 }),
    base('i2', { type: 'roth_ira', annualContribution: 7500, spouse: true }),
  ];
  assert(check(iras).length === 0, 'Two IRAs at the limit, one each, are fine');

  const hsa = (id: string, amount: number, extra: Partial<Account> = {}) =>
    base(id, { type: 'hsa', annualContribution: amount, ...extra });
  assert(
    check([hsa('h1', 4400), hsa('h2', 4400, { spouse: true })]).length === 0,
    'Self-only HSAs have a limit each'
  );
  const family = check([
    hsa('h1', 6000, { hsaCoverage: 'family' }),
    hsa('h2', 6000, { hsaCoverage: 'family', spouse: true }),
  ]);
  assert(
    family.length === 1 && family[0].accountIds.length === 2 && family[0].message.includes('family'),
    'Family coverage is one limit for both spouses: $12,000 is over $8,750'
  );
  assert(
    check([hsa('h1', 4000, { hsaCoverage: 'family' }), hsa('h2', 4750, { hsaCoverage: 'family', spouse: true })]).length === 0,
    'Splitting the family limit between two HSAs is fine'
  );
  assert(
    check(
      [hsa('h1', 5375, { hsaCoverage: 'family' }), hsa('h2', 5375, { hsaCoverage: 'family', spouse: true })],
      { ...profile, currentAge: 55, retirementAge: 60 }
    ).length === 0,
    'From 55 the shared family limit includes a catch-up for each spouse'
  );
}

function testCanadianIncomeSplitting(): void {
  section('CANADA: TAXED AS A COUPLE');

  const single: Profile = { country: 'CA', currentAge: 64, retirementAge: 65, lifeExpectancy: 90, region: 'ON' };
  const couple: Profile = { ...single, incomeSplitting: true };

  const one = caConfig.calculateYearlyTaxes(120000, 20000, single);
  const half = caConfig.calculateYearlyTaxes(60000, 10000, single);
  const two = caConfig.calculateYearlyTaxes(120000, 20000, couple);
  assertApprox(two.federalTax, half.federalTax * 2, 0.01, 'Federal tax is twice the tax on half the income');
  assertApprox(two.regionalTax, half.regionalTax * 2, 0.01, 'Provincial tax is twice the tax on half the income');
  assertApprox(two.taxableIncome, one.taxableIncome, 0.01, 'Taxable income is still the household total');
  assert(
    two.federalTax + two.regionalTax < one.federalTax + one.regionalTax,
    'A couple pays less than one person on the same income'
  );
  const indexed = caConfig.calculateYearlyTaxes(120000, 0, couple, 1.5);
  assertApprox(
    indexed.federalTax,
    caConfig.calculateYearlyTaxes(60000, 0, single, 1.5).federalTax * 2,
    0.01,
    'Indexed brackets apply to each half'
  );
  const quebec = caConfig.calculateYearlyTaxes(120000, 0, { ...couple, region: 'QC' });
  assertApprox(
    quebec.federalTax,
    caConfig.calculateYearlyTaxes(60000, 0, { ...single, region: 'QC' }).federalTax * 2,
    0.01,
    'The Quebec abatement applies to each half'
  );

  assertApprox(
    caConfig.getLowBracketFillTarget(undefined, couple),
    caConfig.getLowBracketFillTarget(undefined, single) * 2,
    0.01,
    'A couple has two first brackets to fill'
  );

  // OAS recovery tax is per person: household income of 1.5× the threshold
  // claws back one person's OAS but leaves each of two people under it.
  const oasProfile: Profile = { ...single, socialSecurityBenefit: 0, secondaryBenefitStartAge: 65 };
  const income = OAS_CLAWBACK_THRESHOLD * 1.5;
  const total = (p: Profile) =>
    calculateCanadianRetirementBenefits(p, 70, income).reduce((sum, b) => sum + b.annualAmount, 0);
  assert(total(oasProfile) < OAS_MAX_MONTHLY * 12, 'One person at 1.5× the threshold loses some OAS');
  assertApprox(
    total({ ...oasProfile, incomeSplitting: true }),
    OAS_MAX_MONTHLY * 12,
    0.01,
    'Split between two, neither is over the threshold'
  );

  // End to end: the same plan pays less lifetime tax as a couple, and a
  // plan that never sets the flag is unaffected.
  const accounts: Account[] = [{
    id: 'rrsp', name: 'RRSP', type: 'rrsp', balance: 2000000, annualContribution: 0,
    contributionGrowthRate: 0, returnRate: 0.05, withdrawalRules: { startAge: 65 },
  }];
  const assumptions: Assumptions = { inflationRate: 0.02, safeWithdrawalRate: 0.05, retirementReturnRate: 0.05 };
  const run = (p: Profile) =>
    calculateWithdrawals(accounts, p, assumptions, calculateAccumulation(accounts, p, caConfig), caConfig, []);
  const singleRun = run(single);
  const coupleRun = run(couple);
  assert(
    coupleRun.lifetimeTaxesPaid < singleRun.lifetimeTaxesPaid * 0.9,
    'Lifetime tax is clearly lower taxed as a couple'
  );
  assertApprox(
    run({ ...single, incomeSplitting: false }).lifetimeTaxesPaid,
    singleRun.lifetimeTaxesPaid,
    0.01,
    'Switched off, it is the same as never set'
  );
  const usProfile: Profile = {
    country: 'US', region: 'CA', currentAge: 64, retirementAge: 65, lifeExpectancy: 90,
    filingStatus: 'single', stateTaxRate: 0,
  };
  const usTax = usConfig.calculateYearlyTaxes(120000, 0, usProfile);
  assertApprox(
    usConfig.calculateYearlyTaxes(120000, 0, { ...usProfile, incomeSplitting: true }).federalTax,
    usTax.federalTax,
    0.01,
    'The flag does nothing in the US'
  );
}

function testCanadianOASAge75Increase(): void {
  section('CANADA: OAS 10% INCREASE FROM 75');

  const profile: Profile = {
    country: 'CA', currentAge: 64, retirementAge: 65, lifeExpectancy: 90, region: 'ON',
    socialSecurityBenefit: 0, secondaryBenefitStartAge: 65,
  };
  const oas = (p: Profile, age: number, income = 0) =>
    calculateCanadianRetirementBenefits(p, age, income).reduce((sum, b) => sum + b.annualAmount, 0);
  const fullOAS = OAS_MAX_MONTHLY * 12;

  assertApprox(oas(profile, 70), fullOAS, 0.01, 'Full OAS at 70 is the age-65 amount');
  assertApprox(oas(profile, 74), fullOAS, 0.01, 'No increase at 74');
  assertApprox(oas(profile, 75), fullOAS * 1.1, 0.01, 'OAS is 10% higher from 75');
  assertApprox(oas(profile, 80), oas(profile, 70) * 1.1, 0.01, 'OAS from 65 at 80 is 1.10× the age-70 amount');

  // The 10% applies to the deferred pension: the two increases multiply.
  const deferred: Profile = { ...profile, secondaryBenefitStartAge: 70 };
  assertApprox(oas(deferred, 72), fullOAS * 1.36, 0.01, 'Deferred to 70: 36% more before 75');
  assertApprox(oas(deferred, 76), fullOAS * 1.36 * 1.1, 0.01, 'Deferred to 70: 10% on top of the deferred amount from 75');

  // The clawback is capped at the larger pension: at the income that
  // removes a 65–74 pension, the 10% increase is still paid at 75+.
  const eliminationIncome = OAS_CLAWBACK_THRESHOLD + fullOAS / 0.15;
  assertApprox(oas(profile, 74, eliminationIncome), 0, 0.01, 'At 74 this income claws back all OAS');
  assertApprox(oas(profile, 80, eliminationIncome), fullOAS * 0.1, 0.01, 'At 80 the same income leaves the 10% increase');
  assertApprox(oas(profile, 80, 1e7), 0, 0.01, 'A high enough income still claws back all of it');
}

function testExistingRRIFMinimums(): void {
  section('CANADA: EXISTING RRIF/LIF MINIMUMS BEFORE 71');

  // A fund that is already a RRIF or LIF owes the minimum every year, at
  // 1 / (90 − age on January 1) below 71. Year turning 66 → age 65 on
  // January 1 → 1/25 = 4%.
  assertApprox(caConfig.getMinimumWithdrawal(66, 500000, 'rrif'), 20000, 0.01,
    'RRIF of $500k in the year turning 66 (65 on Jan 1): minimum $20,000');
  assertApprox(caConfig.getMinimumWithdrawal(66, 500000, 'lif'), 20000, 0.01,
    'LIF follows the same minimum');
  assertApprox(caConfig.getMinimumWithdrawal(65, 100000, 'rrif'), 100000 / 26, 0.01,
    'RRIF in the year turning 65 (64 on Jan 1): 1/26');
  assertApprox(caConfig.getMinimumWithdrawal(71, 100000, 'rrif'), 5000, 0.01,
    'RRIF in the year turning 71 (70 on Jan 1): 5%');
  assertApprox(caConfig.getMinimumWithdrawal(72, 100000, 'rrif'), 5280, 0.01,
    'From 71 on Jan 1 the table applies as before');

  // Accounts that convert at 71 keep the first minimum at 72.
  for (const type of ['rrsp', 'employer_rrsp', 'lira', 'fhsa']) {
    assertApprox(caConfig.getMinimumWithdrawal(66, 500000, type), 0, 0.01, `No ${type} minimum before conversion`);
  }

  // End to end: a RRIF retiree at 65 draws at least the minimum.
  const rrif: Account = {
    id: 'rrif', name: 'RRIF', type: 'rrif', balance: 500000,
    annualContribution: 0, contributionGrowthRate: 0, returnRate: 0,
  };
  const profile: Profile = {
    country: 'CA', currentAge: 66, retirementAge: 66, lifeExpectancy: 68, region: 'ON',
    socialSecurityBenefit: 0, secondaryBenefitAmount: 0,
  };
  const result = calculateWithdrawals(
    [rrif], profile,
    { inflationRate: 0, safeWithdrawalRate: 0.01, retirementReturnRate: 0 },
    calculateAccumulation([rrif], profile, caConfig), caConfig, []
  );
  assertApprox(result.yearlyWithdrawals[0]?.rmdAmount ?? -1, 20000, 0.01,
    'Engine: RRIF minimum applies at 66');
}

function testBenefitStartAgeClamping(): void {
  section('CANADA: CPP/OAS START AGES CLAMPED');

  // Imported files can hold any start age; the engine keeps them legal.
  assertApprox(calculateCPPAdjustment(55, 1000), 640, 0.01, 'CPP from 55 is taken at 60 (0.64×), not 0.28×');
  assertApprox(calculateCPPAdjustment(75, 1000), 1420, 0.01, 'CPP from 75 earns the age-70 increase (1.42×), not 1.84×');
  assertApprox(calculateCPPAdjustment(62, 1000), 784, 0.01, 'In-range CPP start ages are unchanged');
  assertApprox(calculateOASAdjustment(75, 1000, 75), 1360 * 1.1, 0.01, 'OAS from 75 earns the age-70 deferral (1.36×), plus the 75+ increase');
  assertApprox(calculateOASAdjustment(72, 1000, 72), 1360, 0.01, 'OAS deferral stops at 70');
  assertApprox(calculateOASAdjustment(60, 1000, 65), 1000, 0.01, 'OAS from 60 is taken at 65');

  const profile: Profile = {
    country: 'CA', currentAge: 50, retirementAge: 60, lifeExpectancy: 90, region: 'ON',
    socialSecurityBenefit: 12000, socialSecurityStartAge: 55,
    secondaryBenefitAmount: 0,
  };
  const cpp = (p: Profile, age: number) =>
    calculateCanadianRetirementBenefits(p, age, 0).reduce((sum, b) => sum + b.annualAmount, 0);
  assertApprox(cpp(profile, 57), 0, 0.01, 'CPP set to start at 55 pays nothing before 60');
  assertApprox(cpp(profile, 60), 12000 * 0.64, 0.01, 'and pays the age-60 amount from 60');
  const oasProfile: Profile = { ...profile, socialSecurityBenefit: 0, secondaryBenefitAmount: 9000, secondaryBenefitStartAge: 60 };
  assertApprox(cpp(oasProfile, 62), 0, 0.01, 'OAS set to start at 60 pays nothing before 65');
  assertApprox(cpp(oasProfile, 66), 9000, 0.01, 'and pays the full amount from 65 (not zero)');
}

function testProvincialIndexation(): void {
  section('CANADA: PROVINCIAL INDEXATION');

  const f = 1.854; // e.g. ~31 years at 2%
  const profile = (region: string): Profile =>
    ({ country: 'CA', currentAge: 64, retirementAge: 65, lifeExpectancy: 90, region });
  const tax = (region: string, income: number, factor: number) =>
    caConfig.calculateYearlyTaxes(income, 0, profile(region), factor);

  const income = 40000 * f; // $74,160 nominal
  assertApprox(tax('PE', income, f).federalTax, tax('ON', income, f).federalTax, 0.01,
    'Federal tax does not depend on the province');

  // Manitoba (frozen since 2025) and PEI (changed only by budget) do not
  // index by law, but are modeled as keeping pace with inflation: frozen
  // brackets over a decades-long projection would be heavy bracket creep.
  for (const region of ['MB', 'PE']) {
    assertApprox(tax(region, income, f).regionalTax, tax(region, 40000, 1).regionalTax * f, 0.01,
      `${region} brackets are modeled as indexed (no bracket creep)`);
  }

  // Indexed provinces scale exactly with the factor.
  for (const region of ['NB', 'BC', 'AB', 'NS', 'SK']) {
    assertApprox(tax(region, income, f).regionalTax, tax(region, 40000, 1).regionalTax * f, 0.01,
      `${region} brackets are indexed`);
  }

  // Ontario: the $150k and $220k thresholds stay put. At 1.854 the indexed
  // $110,049 threshold would pass $150k, so it stops there and the 11.16%
  // bracket disappears.
  const onIncome = 300000;
  const basic =
    55023 * f * 0.0505 +
    (150000 - 55023 * f) * 0.0915 +
    (220000 - 150000) * 0.1216 +
    (onIncome - 220000) * 0.1316 -
    13261 * f * 0.0505;
  const surtax = 0.20 * (basic - 5940 * f) + 0.36 * (basic - 7603 * f);
  // Plus the top health premium, $900 over $200,600.
  assertApprox(tax('ON', onIncome, f).regionalTax, basic + surtax + 900, 0.01,
    'Ontario keeps $150k/$220k fixed while indexing the rest');
  assert(tax('ON', 140000 * 1.2, 1.2).regionalTax > tax('ON', 140000, 1).regionalTax * 1.2 + 1,
    'Ontario income above $150k sees bracket creep');
  // (Less the health premium, which is not indexed: $750 at both incomes.)
  assertApprox(tax('ON', 100000 * 1.2, 1.2).regionalTax - 750, (tax('ON', 100000, 1).regionalTax - 750) * 1.2, 0.01,
    'Ontario income below the fixed thresholds is indexed as before');
}

function testCanadianBenefitBreakdown(): void {
  section('CANADA: OAS GROSS AND CLAWBACK REPORTED');

  const profile: Profile = {
    country: 'CA', currentAge: 64, retirementAge: 65, lifeExpectancy: 90, region: 'ON',
    socialSecurityBenefit: 12000, socialSecurityStartAge: 65, secondaryBenefitStartAge: 65,
  };
  const fullOAS = OAS_MAX_MONTHLY * 12;
  const income = OAS_CLAWBACK_THRESHOLD + 20000;
  const benefits = calculateCanadianRetirementBenefits(profile, 70, income);
  const cpp = benefits.find(b => b.benefit === 'cpp');
  const oas = benefits.find(b => b.benefit === 'oas');
  assertApprox(cpp?.clawback ?? -1, 0, 0.01, 'CPP has no clawback');
  assertApprox(cpp?.grossAnnualAmount ?? -1, 12000, 0.01, 'CPP gross is what is paid');
  assertApprox(oas?.grossAnnualAmount ?? -1, fullOAS, 0.01, 'OAS gross is the pension before clawback');
  assertApprox(oas?.clawback ?? -1, 3000, 0.01, 'OAS clawback is 15% of the excess');
  assertApprox(oas?.annualAmount ?? -1, fullOAS - 3000, 0.01, 'OAS paid is gross less clawback');

  // A full clawback still reports the entry, paying nothing.
  const clawedBack = calculateCanadianRetirementBenefits(profile, 70, 1e7).find(b => b.benefit === 'oas');
  assertApprox(clawedBack?.annualAmount ?? -1, 0, 0.01, 'Fully clawed back OAS pays nothing');
  assertApprox(clawedBack?.clawback ?? -1, fullOAS, 0.01, 'and reports the whole pension as clawback');
}

function testOASClawbackIncomeBase(): void {
  section('CANADA: OAS CLAWBACK TESTS INCOME BEFORE THE REPAYMENT');

  // A large RRIF keeps income over the threshold every year. The recovery
  // tax is assessed on income with the whole pension in it, so each year's
  // clawback is 15% of (last year's withdrawals + last year's gross OAS −
  // threshold): it must not use the OAS left after last year's clawback.
  const profile: Profile = {
    country: 'CA', region: 'ON', currentAge: 71, retirementAge: 72, lifeExpectancy: 82,
    socialSecurityBenefit: 0, secondaryBenefitStartAge: 65,
  };
  const accounts: Account[] = [{
    id: 'rrif', name: 'RRIF', type: 'rrif', balance: 2300000, annualContribution: 0,
    contributionGrowthRate: 0, returnRate: 0.05, withdrawalRules: { startAge: 72 },
  }];
  const assumptions: Assumptions = { inflationRate: 0, safeWithdrawalRate: 0.04, retirementReturnRate: 0.05 };
  const rows = calculateWithdrawals(
    accounts, profile, assumptions, calculateAccumulation(accounts, profile, caConfig), caConfig, []
  ).yearlyWithdrawals;
  const grossOAS = (age: number) => OAS_MAX_MONTHLY * 12 * (age >= 75 ? 1.1 : 1);

  let matches = true;
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1];
    const clawback = Math.min(
      grossOAS(rows[i].age),
      Math.max(0, (prev.totalWithdrawal + grossOAS(prev.age) - OAS_CLAWBACK_THRESHOLD) * 0.15)
    );
    if (Math.abs(rows[i].governmentBenefitIncome - (grossOAS(rows[i].age) - clawback)) > 1) matches = false;
  }
  assert(matches, 'Every year\'s OAS is the gross less 15% of last year\'s income with the gross OAS over the threshold');
  const at74 = rows.find(r => r.age === 74)!;
  const at73 = rows.find(r => r.age === 73)!;
  assertApprox(
    at74.governmentBenefitIncome,
    grossOAS(74) - (at73.totalWithdrawal + grossOAS(73) - OAS_CLAWBACK_THRESHOLD) * 0.15,
    1,
    'Hand computation for 74'
  );
  // Withdrawals rise every year, so the clawback does too: OAS paid only
  // falls, except where the pension itself rises 10% at 75.
  const steady = rows.slice(1).every((r, i) =>
    r.age === 75 || r.governmentBenefitIncome <= rows[i].governmentBenefitIncome + 0.01
  );
  assert(steady, 'OAS paid does not swing back up from year to year');
}

function testOASClawbackThresholdYear(): void {
  section('CANADA: OAS CLAWBACK THRESHOLD IN TODAY\'S DOLLARS');

  // OAS_CLAWBACK_THRESHOLD is a 2027 figure; the income it is tested
  // against is in today's dollars. In 2026 at 3% inflation the threshold in
  // today's dollars is 97,801 / 1.03; in 2029 it is 97,801 × 1.03².
  const thresholdIndex = (year: number) => Math.pow(1.03, year - 2027);
  const fullOAS = OAS_MAX_MONTHLY * 12;
  assertApprox(
    calculateOASClawback(120000, fullOAS, thresholdIndex(2026)),
    (120000 - OAS_CLAWBACK_THRESHOLD / 1.03) * 0.15,
    0.01,
    'Clawback uses the threshold deflated to 2026 dollars'
  );

  // Engine: an already-retired plan's first year tests its spending (in
  // today's dollars) against the threshold in today's dollars.
  const profile: Profile = {
    country: 'CA', region: 'ON', currentAge: 70, retirementAge: 70, lifeExpectancy: 75,
    socialSecurityBenefit: 0, secondaryBenefitStartAge: 65,
  };
  const accounts: Account[] = [{
    id: 'tfsa', name: 'TFSA', type: 'tfsa', balance: 5000000, annualContribution: 0,
    contributionGrowthRate: 0, returnRate: 0.03,
  }];
  const assumptions: Assumptions = {
    inflationRate: 0.03, safeWithdrawalRate: 0.04, retirementReturnRate: 0.03,
    spendingMode: 'amount', annualSpending: 120000,
  };
  const firstYearOAS = (year: number) => {
    pinCurrentYear(year);
    const row = calculateWithdrawals(
      accounts, profile, assumptions, calculateAccumulation(accounts, profile, caConfig), caConfig, []
    ).yearlyWithdrawals[0];
    pinCurrentYear(2026);
    return row.governmentBenefitIncome;
  };
  for (const year of [2026, 2027, 2029]) {
    const clawback = (120000 - OAS_CLAWBACK_THRESHOLD * thresholdIndex(year)) * 0.15;
    assertApprox(firstYearOAS(year), fullOAS - clawback, 0.01, `Planned in ${year}: OAS is the pension less 15% over the threshold in ${year} dollars`);
  }
}

function testStateTaxExcludesSocialSecurity(): void {
  section('US: STATE TAX LEAVES OUT SOCIAL SECURITY');

  // MFJ, $60k Social Security + $60k traditional: $45,100 of the benefit is
  // federally taxable, but most states don't tax it, so the 5% state rate
  // applies to $60,000 − $33,200 standard deduction = $26,800.
  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 66, retirementAge: 67, lifeExpectancy: 67,
    filingStatus: 'married_filing_jointly', stateTaxRate: 0.05,
  };
  const taxableSS = calculateTaxableSocialSecurity(60000, 60000, 'married_filing_jointly');
  assertApprox(taxableSS, 45100, 0.01, 'Federally taxable Social Security');
  const direct = usConfig.calculateYearlyTaxes(60000 + taxableSS, 0, profile, 1, taxableSS);
  assertApprox(direct.regionalTax, (60000 - 33200) * 0.05, 0.01, 'State tax is on the other income only');
  assertApprox(
    usConfig.calculateYearlyTaxes(60000, 0, profile, 1).regionalTax,
    direct.regionalTax,
    0.01,
    'Without benefits the state tax is unchanged'
  );
  assertApprox(
    usConfig.calculateYearlyTaxes(20000 + 30000, 0, profile, 1, 30000).regionalTax,
    0,
    0.01,
    'The state base does not go below zero'
  );

  // End to end: the engine passes the taxable benefit through.
  const accounts: Account[] = [{
    id: 'ira', name: 'IRA', type: 'traditional_ira', balance: 1000000, annualContribution: 0,
    contributionGrowthRate: 0, returnRate: 0, withdrawalRules: { startAge: 67 },
  }];
  const streams: IncomeStream[] = [
    { id: 'ss', name: 'Social Security', monthlyAmount: 5000, startAge: 67, taxTreatment: 'social_security' },
  ];
  const assumptions: Assumptions = { inflationRate: 0, safeWithdrawalRate: 0.12, retirementReturnRate: 0 };
  const row = calculateWithdrawals(
    accounts, profile, assumptions, calculateAccumulation(accounts, profile, usConfig), usConfig, streams
  ).yearlyWithdrawals[0];
  assertApprox(row.totalWithdrawal, 60000, 0.01, 'Engine withdraws $60k on top of the benefit');
  // At 67 the deduction is $33,200 + 2 x $1,700 = $36,600.
  assertApprox(row.stateTax, (60000 - 36600) * 0.05, 0.01, 'Engine state tax leaves out Social Security');
}

function testStaleSpendingSteps(): void {
  section('SPENDING: CHANGES AT OR BEFORE RETIREMENT ARE IGNORED');

  // The form refuses these, but an imported plan or a retirement age raised
  // later can hold them. They must not replace the base amount.
  const assumptions: Assumptions = {
    inflationRate: 0, safeWithdrawalRate: 0.04, retirementReturnRate: 0,
    spendingMode: 'amount', annualSpending: 50000,
    spendingSteps: [
      { fromAge: 60, annualSpending: 10000 },
      { fromAge: 65, annualSpending: 20000 },
      { fromAge: 70, annualSpending: 30000 },
    ],
  };
  assert(
    activeSpendingSteps(assumptions, 65).map(s => s.fromAge).join() === '70',
    'Only the change after retirement is active'
  );
  assertApprox(spendingAtAge(assumptions, 65, 65), 50000, 0.01, 'Base amount at retirement');
  assertApprox(spendingAtAge(assumptions, 70, 65), 30000, 0.01, 'Later change still applies');
  assertApprox(spendingAtAge(assumptions, 65), 20000, 0.01, 'Without a retirement age every step applies (old signature)');

  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 64, retirementAge: 65, lifeExpectancy: 72,
    filingStatus: 'single', stateTaxRate: 0,
  };
  const accounts: Account[] = [{
    id: 'roth', name: 'Roth', type: 'roth_ira', balance: 1000000, annualContribution: 0,
    contributionGrowthRate: 0, returnRate: 0,
  }];
  const run = (p: Profile) => calculateWithdrawals(
    accounts, p, assumptions, calculateAccumulation(accounts, p, usConfig), usConfig, []
  ).yearlyWithdrawals;
  const rows = run(profile);
  assertApprox(rows.find(r => r.age === 65)!.targetSpending, 50000, 0.01, 'Engine spends the base amount from retirement');
  assertApprox(rows.find(r => r.age === 69)!.targetSpending, 50000, 0.01, 'and until the next valid change');
  assertApprox(rows.find(r => r.age === 70)!.targetSpending, 30000, 0.01, 'then the change after retirement');

  // Already retired: the form accepts a change after the planned
  // retirement age even if it is before today, and it is in effect now.
  const retired = run({ ...profile, currentAge: 68 });
  assertApprox(retired[0].targetSpending, 50000, 0.01, 'Already retired: changes at or before the planned retirement are still ignored');
  assertApprox(
    run({ ...profile, currentAge: 71 })[0].targetSpending,
    30000,
    0.01,
    'Already retired: a change since the planned retirement is in effect today'
  );

  // The portfolio needed ignores them too. A $0 change at retirement used to
  // zero the search's upper bound, so the answer came back missing.
  const small: Account[] = [{ ...accounts[0], balance: 1000 }];
  const smallAccum = calculateAccumulation(small, profile, usConfig);
  const withoutStale = calculateRequiredPortfolio(
    small, profile, { ...assumptions, spendingSteps: [] }, smallAccum, usConfig, []
  );
  const withStale = calculateRequiredPortfolio(
    small, profile, { ...assumptions, spendingSteps: [{ fromAge: 65, annualSpending: 0 }] }, smallAccum, usConfig, []
  );
  assertApprox(withoutStale ?? -1, 400000, 400000 * 0.001, 'Portfolio needed: 8 years of $50,000');
  assert(
    withStale !== null && Math.abs(withStale - (withoutStale ?? 0)) < 1,
    `Portfolio needed ignores a $0 change at the retirement age (${withStale} vs ${withoutStale})`
  );
}

function testConvertedFundStartAges(): void {
  section('CANADA: RRIF/LIF START AGES FOLLOW RETIREMENT');

  // A RRIF or LIF owes a minimum every year, so withdrawals start at
  // retirement: that is its default and latest start age, not 72.
  const birthYear = 2026 - 60;
  const account = (type: string): Account => ({
    id: type, name: type, type: type as Account['type'], balance: 500000, annualContribution: 0,
    contributionGrowthRate: 0, returnRate: 0.05,
  });
  for (const type of ['rrif', 'lif']) {
    assertApprox(getDefaultWithdrawalAge(account(type), 75, caConfig, birthYear), 75, 0, `${type}: default is the retirement age past 72`);
    assertApprox(getDefaultWithdrawalAge(account(type), 60, caConfig, birthYear), 60, 0, `${type}: default is the retirement age before 72`);
    assertApprox(getMaxWithdrawalAge(account(type), 90, caConfig, birthYear, 65), 65, 0, `${type}: latest start is the retirement age`);
  }
  assertApprox(getMaxWithdrawalAge(account('rrif'), 90, caConfig, birthYear), 72, 0, 'Without a retirement age the old cap applies');
  // The account form words the cap from this: retirement for these, the
  // first minimum for the rest.
  assert(
    owesMinimumEveryYear(account('rrif'), caConfig, birthYear) &&
      owesMinimumEveryYear(account('lif'), caConfig, birthYear) &&
      !owesMinimumEveryYear(account('rrsp'), caConfig, birthYear) &&
      !owesMinimumEveryYear({ ...account('ira'), type: 'traditional_ira' }, usConfig, birthYear),
    'Only a RRIF or LIF owes a minimum every year'
  );
  assertApprox(getDefaultWithdrawalAge(account('rrsp'), 75, caConfig, birthYear), 72, 0, 'An RRSP still defaults to its first minimum at 72');
  assertApprox(getMaxWithdrawalAge(account('rrsp'), 90, caConfig, birthYear, 65), 72, 0, 'An RRSP can still start as late as 72');

  // Engine: a RRIF set to start at 70 while retiring at 65 still pays its
  // minimum from 65, from the RRIF itself.
  const profile: Profile = {
    country: 'CA', region: 'ON', currentAge: 64, retirementAge: 65, lifeExpectancy: 70,
    socialSecurityBenefit: 0, secondaryBenefitAmount: 0,
  };
  const accounts: Account[] = [
    { ...account('rrif'), withdrawalRules: { startAge: 70 } },
    { ...account('tfsa'), type: 'tfsa' },
  ];
  const assumptions: Assumptions = { inflationRate: 0, safeWithdrawalRate: 0.01, retirementReturnRate: 0 };
  const accumulation = calculateAccumulation(accounts, profile, caConfig);
  const first = calculateWithdrawals(accounts, profile, assumptions, accumulation, caConfig, []).yearlyWithdrawals[0];
  assertApprox(
    first.withdrawals.rrif,
    accumulation.finalBalances.rrif / 26,
    1,
    'The RRIF minimum at 65 (1/(90 − 64)) comes from the RRIF'
  );
}

function testSeniorDeductions(): void {
  section('US: DEDUCTIONS AT 65 AND OLDER');

  const single: Profile = {
    country: 'US', region: 'CA', currentAge: 65, retirementAge: 65, lifeExpectancy: 90,
    filingStatus: 'single', stateTaxRate: 0.05,
  };
  const mfj: Profile = { ...single, filingStatus: 'married_filing_jointly' };
  const at = (profile: Profile, income: number, age: number, year: number, index = 1, gains = 0) =>
    usConfig.calculateYearlyTaxes(income, gains, profile, index, 0, { age, year, pensionIncome: 0 });

  assertApprox(at(single, 60000, 64, 2027).federalTax, usConfig.calculateYearlyTaxes(60000, 0, single).federalTax, 0.01,
    'Nothing extra at 64');
  // $60,000 - $16,600 - $2,100 - $6,000 = $35,300: $1,280 + $22,500 x 12%
  assertApprox(at(single, 60000, 65, 2027).federalTax, 3980, 0.01, 'Single, 65, 2027: $2,100 + $6,000 more');
  // $60,000 - $18,700 = $41,300: $1,280 + $28,500 x 12%
  assertApprox(at(single, 60000, 65, 2029).federalTax, 4700, 0.01, 'The $6,000 ends after 2028; the $2,100 stays');
  // $100,000 - $33,200 - $3,400 - $12,000 = $51,400: $2,560 + $25,800 x 12%
  assertApprox(at(mfj, 100000, 65, 2028).federalTax, 5656, 0.01, 'Joint: both amounts twice');
  assertApprox(at(mfj, 100000, 65, 2028).regionalTax, (100000 - 36600) * 0.05, 0.01,
    'State tax gets the 65+ standard deduction, not the $6,000');

  assertApprox(calculateSeniorDeduction(75000, 'single', 70, 2027), 6000, 0.01, 'Whole at the threshold');
  assertApprox(calculateSeniorDeduction(100000, 'single', 70, 2027), 4500, 0.01, 'Single, $100k: $4,500');
  assertApprox(calculateSeniorDeduction(175000, 'single', 70, 2027), 0, 0.01, 'Single: gone at $175k');
  assertApprox(calculateSeniorDeduction(200000, 'married_filing_jointly', 70, 2027), 6000, 0.01,
    'Joint, $200k: each $6,000 loses $3,000');
  assertApprox(calculateSeniorDeduction(250000, 'married_filing_jointly', 70, 2027), 0, 0.01, 'Joint: gone at $250k');

  // All gains: the extra deductions shelter them too. $80,000 - $16,600 -
  // $2,100 = $61,300; ($61,300 - $51,050) x 15%
  assertApprox(at(single, 0, 65, 2030, 1, 80000).federalTax, 1537.5, 0.01, 'The additions offset capital gains');
  assertApprox(at(single, 120000, 65, 2040, 2).federalTax, 2 * 4700, 0.01, 'The $2,100 is indexed');

  assertApprox(usConfig.getLowBracketFillTarget('single', single, 64), 68625, 0.01, 'Bracket fill before 65');
  assertApprox(usConfig.getLowBracketFillTarget('single', single, 65), 70725, 0.01, 'Bracket fill from 65: $2,100 more');
  assertApprox(usConfig.getLowBracketFillTarget('married_filing_jointly', mfj, 65), 140650, 0.01, 'Joint: $3,400 more');
}

function testReinvestedMinimums(): void {
  section('MINIMUM WITHDRAWALS BEYOND SPENDING ARE REINVESTED');

  const ira: Account = {
    id: 'ira', name: 'IRA', type: 'traditional_ira', balance: 2650000, annualContribution: 0,
    contributionGrowthRate: 0, returnRate: 0,
  };
  const brokerage: Account = {
    id: 'brk', name: 'Brokerage', type: 'taxable', balance: 50000, costBasis: 20000, annualContribution: 0,
    contributionGrowthRate: 0, returnRate: 0,
  };
  // 75 in 2026 (born 1951, RMDs from 73).
  const profile: Profile = {
    country: 'US', region: 'CA', currentAge: 75, retirementAge: 75, lifeExpectancy: 80,
    filingStatus: 'single', stateTaxRate: 0,
  };
  const amount: Assumptions = {
    inflationRate: 0, safeWithdrawalRate: 0.04, retirementReturnRate: 0.05,
    spendingMode: 'amount', annualSpending: 40000,
  };
  const run = (accounts: Account[], assumptions: Assumptions, p: Profile = profile, config = usConfig) =>
    calculateWithdrawals(accounts, p, assumptions, calculateAccumulation(accounts, p, config), config, []);

  const own = run([ira, brokerage], amount);
  const y = own.yearlyWithdrawals[0];
  assertApprox(y.rmdAmount, 2650000 / 24.6, 0.01, 'RMD at 75');
  assertApprox(y.reinvestedAmount, y.rmdAmount - 40000 - y.totalTax, 1, 'Amount mode: what is left after spending and all tax');
  assertApprox(y.remainingBalances.brk, (50000 + y.reinvestedAmount) * 1.05, 0.01, 'It goes into the plan’s taxable account, then grows');
  assert(own.reinvestmentAccount === undefined, 'No account is generated when the plan has one');

  const generated = run([ira], amount);
  const g = generated.yearlyWithdrawals[0];
  const id = generated.reinvestmentAccount?.id ?? '';
  assert(generated.reinvestmentAccount?.type === 'taxable', 'Without a taxable account one is opened');
  assertApprox(g.remainingBalances[id], g.reinvestedAmount * 1.05, 0.01, 'The opened account holds the money');
  assertApprox(g.totalRemainingBalance, (2650000 - g.totalWithdrawal + g.reinvestedAmount) * 1.05, 0.01, 'The total includes it');

  // % of portfolio: spending (before tax) of 2% = $53,000; the tax caused by
  // the excess is paid from the excess.
  const rate = run([ira], { ...amount, spendingMode: 'withdrawalRate', safeWithdrawalRate: 0.02 }).yearlyWithdrawals[0];
  const spentTax = usConfig.calculateYearlyTaxes(53000, 0, profile, 1, 0, { age: 75, year: 2026, pensionIncome: 0 }).federalTax;
  assertApprox(rate.reinvestedAmount, rate.rmdAmount - 53000 - (rate.totalTax - spentTax), 0.01,
    'Rate mode: the excess less the tax it caused');
  assertApprox(rate.afterTaxIncome - rate.reinvestedAmount, 53000 - spentTax, 0.01,
    'Rate mode: spending after tax is what it would be without the excess');

  // The money is spent later, and only its growth is taxed.
  const late = run([{ ...ira, balance: 300000 }], {
    ...amount, annualSpending: 0, spendingSteps: [{ id: 's', fromAge: 77, annualSpending: 200000 }],
  });
  const lateId = late.reinvestmentAccount?.id ?? '';
  assert(late.yearlyWithdrawals[2].withdrawals[lateId] > 0, 'Later spending draws on the reinvested money');

  const plenty = run([ira], { ...amount, annualSpending: 150000 });
  assert(
    plenty.yearlyWithdrawals.every(r => r.reinvestedAmount === 0) && plenty.reinvestmentAccount === undefined,
    'Spending above the RMD: nothing is reinvested and no account appears'
  );

  const rrsp: Account = { ...ira, id: 'rrsp', name: 'RRSP', type: 'rrsp' };
  const ca = run([rrsp], amount, { ...profile, country: 'CA', region: 'ON' }, caConfig);
  assert(ca.reinvestmentAccount?.type === 'non_registered' && ca.yearlyWithdrawals[0].reinvestedAmount > 0,
    'Canada: RRIF minimums beyond spending go to a non-registered account');

  // Quebec: $1 of pension income earns $1.25 of credit base, so a small
  // minimum can lower the tax. No more than the minimum is reinvested.
  const qcProfile: Profile = { ...profile, country: 'CA', region: 'QC' };
  const small: Account[] = [{ ...rrsp, balance: 1000 }];
  const other: IncomeStream[] = [
    { id: 'rent', name: 'Rent', monthlyAmount: 3000, startAge: 65, taxTreatment: 'other_income' },
  ];
  const qc = calculateWithdrawals(
    small, qcProfile, { ...amount, spendingMode: 'withdrawalRate' },
    calculateAccumulation(small, qcProfile, caConfig), caConfig, other
  ).yearlyWithdrawals[0];
  assertApprox(qc.reinvestedAmount, qc.rmdAmount, 0.01, 'Quebec: a tax-lowering minimum is reinvested whole, no more');
}

function testBirthYearUsesPinnedYear(): void {
  section('BIRTH YEAR FOLLOWS THE PINNED CALENDAR YEAR');
  pinCurrentYear(2031);
  assertApprox(birthYearFromAge(40), 1991, 0, 'birthYearFromAge reads currentCalendarYear');
  pinCurrentYear(2026);
  assertApprox(birthYearFromAge(40), 1986, 0, 'and follows it back');
}

function runAllTests(): void {
  console.log('\n' + '🧪 RETIREMENT CALCULATOR MATH TESTS '.padEnd(60, '='));
  console.log('Running comprehensive tests on all calculations...\n');

  testTaxCalculations();
  testRMDCalculations();
  testAccumulationPhase();
  testWithdrawalPhase();
  testIncomeContinuity();
  testEdgeCases();
  testCapitalGainsEdgeCases();
  testWithdrawalStrategyDetails();
  testCostBasisTracking();
  testRMDInteractions();
  testInflationConsistency();
  testPortfolioDepletion();
  testTotalFederalTaxIntegration();
  testCanadianCalculations();
  testCanadaProvincialFidelity();
  testSocialSecurityPhaseIn();
  testInflationIndexing();
  testWithdrawalWithConfigurableAge();
  testWithdrawalDefaults();
  testEarlyWithdrawalPenalties();
  testIncomeStreamCalculator();
  testSpendingStepRules();
  testWithdrawalAgesFollowRetirement();
  testNumberInputParsing();
  testIncomeStreamWithdrawals();
  testEmployerContributions();
  testContributionLimits();
  testNetInvestmentIncomeTax();
  testUSTaxCoverage();
  testFixedIncomeStreams();
  testSpendingAmountMode();
  testReturnScenarios();
  testAlreadyRetiredPlan();
  testEmptyPortfolioRetirement();
  testRequiredPortfolioBounds();
  testPlanFixes();
  testEarlyAccessOrder();
  testDepletionMeansShortfall();
  testRMDFromLateStartAccounts();
  testTaxTableYear();
  testGrossUpAtHighMarginalRates();
  testEmployerSubAccountStartAge();
  testIncomeStreamEndAgeZero();
  testRoth401kEmployerMoney();
  testCoupleAccountSettings();
  testCanadianIncomeSplitting();
  testCanadianOASAge75Increase();
  testExistingRRIFMinimums();
  testBenefitStartAgeClamping();
  testProvincialIndexation();
  testCanadianBenefitBreakdown();
  testOASClawbackIncomeBase();
  testOASClawbackThresholdYear();
  testStateTaxExcludesSocialSecurity();
  testStaleSpendingSteps();
  testConvertedFundStartAges();
  testBirthYearUsesPinnedYear();
  testSeniorDeductions();
  testReinvestedMinimums();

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
