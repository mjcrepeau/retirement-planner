/**
 * Canadian tax tables, checked province by province against a second,
 * independent transcription of the published 2027 figures.
 *
 * The brackets, rates and basic personal amounts below were typed from the
 * sources listed, not copied from src/countries/canada/constants.ts, and the
 * expected tax is computed by the small bracket calculator in this file. A
 * mismatch means the constants (or this transcription) are wrong.
 *
 * Sources (retrieved December 2026):
 * - Federal: canada.ca, "Adjustment of personal income tax and benefit
 *   amounts" (2027 column): brackets 60,044 / 120,088 / 186,157 / 265,203,
 *   BPA 16,879 (maximum), indexation 2.6%.
 *   https://www.canada.ca/en/revenue-agency/services/tax/individuals/frequently-asked-questions-individuals/adjustment-personal-income-tax-benefit-amounts.html
 * - Provinces and territories: taxtips.ca, https://www.taxtips.ca/taxrates/<code>.htm
 *   (ab, bc, mb, nb, nl, ns, nt, nu, on, pe, qc, sk, yt), 2027 columns.
 *
 * Modeled simplifications (documented in CLAUDE.md), which the expected
 * figures follow: the federal and Yukon basic personal amounts at their
 * maximum (no phase-down between the 29% and 33% thresholds, which
 * taxtips shows as 29.29% / 12.93% effective rates), no other credits but
 * those at 65 (SENIORS below).
 *
 * Run with: npx tsx src/tests/provinces.test.ts
 */

import { getCountryConfig } from '../countries';
import {
  calculateProvincialIncomeTax,
  calculateFederalIncomeTax,
  federalSeniorAmount,
  provincialSeniorAmount,
} from '../countries/canada/taxes';
import type { Profile } from '../types';
import { pinCurrentYear } from '../utils/constants';

pinCurrentYear(2026);

const ca = getCountryConfig('CA');

let passed = 0;
let failed = 0;

function assertApprox(actual: number, expected: number, tolerance: number, message: string): void {
  const diff = Math.abs(actual - expected);
  if (diff <= tolerance) {
    console.log(`  ✓ ${message} (got ${actual.toFixed(2)}, expected ${expected.toFixed(2)})`);
    passed++;
  } else {
    console.error(`  ✗ ${message} (got ${actual.toFixed(2)}, expected ${expected.toFixed(2)}, diff: ${diff.toFixed(2)})`);
    failed++;
  }
}

function section(name: string): void {
  console.log(`\n${'='.repeat(60)}\n${name}\n${'='.repeat(60)}`);
}

// ---------------------------------------------------------------------------
// Independent transcription (2027)
// ---------------------------------------------------------------------------

/** [upper threshold, rate] pairs; the last threshold is Infinity. */
type Table = [number, number][];

interface Jurisdiction {
  table: Table;
  bpa: number;
}

const FEDERAL: Jurisdiction = {
  table: [[60044, 0.14], [120088, 0.205], [186157, 0.26], [265203, 0.29], [Infinity, 0.33]],
  bpa: 16879,
};

const PROVINCES: Record<string, Jurisdiction> = {
  AB: {
    table: [[62424, 0.08], [157344, 0.10], [188813, 0.12], [251750, 0.13], [377625, 0.14], [Infinity, 0.15]],
    bpa: 23225,
  },
  BC: {
    table: [[50363, 0.056], [100728, 0.077], [115648, 0.105], [140430, 0.1229], [190405, 0.147], [265545, 0.168], [Infinity, 0.205]],
    // taxtips' 2027 table shows $32,000: a pledge of the government elected
    // in October 2026, not yet legislated or confirmed by the CRA (the page
    // says so). The amount in law, unindexed for 2027 (Budget 2026), is
    // 2026's $13,216, which is what is tested here.
    bpa: 13216,
  },
  MB: { table: [[47000, 0.108], [100000, 0.1275], [Infinity, 0.174]], bpa: 15780 },
  NB: { table: [[53693, 0.094], [107388, 0.14], [198902, 0.16], [Infinity, 0.195]], bpa: 14019 },
  NL: {
    table: [[46152, 0.087], [92303, 0.145], [164792, 0.158], [230710, 0.178], [294734, 0.198], [589469, 0.208], [1178938, 0.213], [Infinity, 0.218]],
    bpa: 15495,
  },
  NS: { table: [[32080, 0.0879], [64160, 0.1495], [100827, 0.1667], [162624, 0.175], [Infinity, 0.21]], bpa: 12350 },
  NT: { table: [[54381, 0.059], [108765, 0.086], [176827, 0.122], [Infinity, 0.1405]], bpa: 18672 },
  NU: { table: [[57252, 0.04], [114503, 0.07], [186156, 0.09], [Infinity, 0.115]], bpa: 20170 },
  ON: { table: [[55023, 0.0505], [110049, 0.0915], [150000, 0.1116], [220000, 0.1216], [Infinity, 0.1316]], bpa: 13261 },
  PE: { table: [[33928, 0.095], [65820, 0.1347], [106890, 0.166], [142520, 0.1762], [200000, 0.19], [Infinity, 0.20]], bpa: 15000 },
  QC: { table: [[56055, 0.14], [112105, 0.19], [136410, 0.24], [Infinity, 0.2575]], bpa: 19549 },
  SK: { table: [[55950, 0.105], [159856, 0.125], [Infinity, 0.145]], bpa: 21411 },
  YT: { table: [[60044, 0.064], [120088, 0.09], [186157, 0.109], [500000, 0.128], [Infinity, 0.15]], bpa: 16879 },
};

/**
 * Amounts at 65, 2027: age amount, the net income where it starts to shrink
 * and where it is gone (both as printed), pension income maximum, supplement.
 * Typed from CRA's 2027 forms TD1 and TD1<code>
 * (https://www.canada.ca/content/dam/cra-arc/formspubs/pbg/td1on/td1on-27e.pdf
 * and so on). The printed end point checks the 15% rate too.
 */
const SENIORS: Record<string, [number, number, number, number, number]> = {
  FED: [9448, 47639, 110626, 2000, 0],
  AB: [6472, 48179, 91326, 1788, 0],
  BC: [5927, 44119, 83633, 1000, 0],
  MB: [3728, 27749, 52602, 1000, 0],
  NB: [6318, 47035, 89155, 1000, 0],
  NL: [7378, 40429, 89616, 1000, 0],
  NS: [6030, 30828, 71028, 1173, 0],
  NT: [9133, 47639, 108526, 1000, 0],
  NU: [12876, 47639, 133479, 2000, 0],
  ON: [6475, 48202, 91369, 1834, 0],
  PE: [6510, 36600, 80000, 1000, 0],
  SK: [6054, 45069, 85429, 1000, 3136],
  YT: [9448, 47639, 110626, 2000, 0],
};

// Ontario surtax 2027: 20% of Ontario tax over $5,940, plus 36% over $7,603.
const ON_SURTAX: [number, number][] = [[5940, 0.20], [7603, 0.36]];
// Quebec abatement: 16.5% of basic federal tax.
const QC_ABATEMENT = 0.165;

// ---------------------------------------------------------------------------
// Independent calculator
// ---------------------------------------------------------------------------

function bracketTax(income: number, table: Table): number {
  let tax = 0;
  let floor = 0;
  for (const [top, rate] of table) {
    if (income <= floor) break;
    tax += (Math.min(income, top) - floor) * rate;
    floor = top;
  }
  return tax;
}

/** Tax after the basic personal amount, a credit at the lowest rate. */
function basicTax(income: number, j: Jurisdiction): number {
  return Math.max(0, bracketTax(income, j.table) - j.bpa * j.table[0][1]);
}

function expectedFederal(taxable: number, province: string): number {
  const tax = basicTax(taxable, FEDERAL);
  return province === 'QC' ? tax * (1 - QC_ABATEMENT) : tax;
}

/**
 * The Ontario Health Premium as the province's own table lays it out, band
 * by band of taxable income (Ontario Taxation Act s. 33.1; never indexed).
 */
function ontarioHealthPremium(taxable: number): number {
  if (taxable <= 20000) return 0;
  if (taxable <= 25000) return 0.06 * (taxable - 20000);
  if (taxable <= 36000) return 300;
  if (taxable <= 38500) return 300 + 0.06 * (taxable - 36000);
  if (taxable <= 48000) return 450;
  if (taxable <= 48600) return 450 + 0.25 * (taxable - 48000);
  if (taxable <= 72000) return 600;
  if (taxable <= 72600) return 600 + 0.25 * (taxable - 72000);
  if (taxable <= 200000) return 750;
  if (taxable <= 200600) return 750 + 0.25 * (taxable - 200000);
  return 900;
}

function expectedProvincial(taxable: number, province: string): number {
  const tax = basicTax(taxable, PROVINCES[province]);
  if (province !== 'ON') return tax;
  return (
    tax +
    ON_SURTAX.reduce((sum, [threshold, rate]) => sum + rate * Math.max(0, tax - threshold), 0) +
    ontarioHealthPremium(taxable)
  );
}

function profile(region: string, incomeSplitting = false): Profile {
  return { country: 'CA', currentAge: 65, retirementAge: 65, lifeExpectancy: 90, region, incomeSplitting };
}

// ---------------------------------------------------------------------------

function testSeniorAmounts(): void {
  section('AGE AND PENSION INCOME AMOUNTS AT 65, 2027');
  const amount = (code: string, netIncome: number, pensionIncome: number, householdSize = 1, index = 1) => {
    const income = { netIncome, pensionIncome, householdSize };
    return code === 'FED' ? federalSeniorAmount(income, index) : provincialSeniorAmount(income, code, index);
  };
  for (const [code, [age, start, end, pension, supplement]] of Object.entries(SENIORS)) {
    assertApprox(amount(code, start, 0), age + supplement, 0.01, `${code}: whole age amount at ${start}`);
    assertApprox(amount(code, end, 0), supplement, 0.2, `${code}: age amount gone at ${end}`);
    assertApprox(amount(code, end - 1000, 0), supplement + 150, 0.2, `${code}: $150 left $1,000 below that`);
    assertApprox(amount(code, 200000, 50000), pension + supplement, 0.01, `${code}: pension income amount`);
    assertApprox(amount(code, 200000, 400), 400 + supplement, 0.01, `${code}: no more than the pension income`);
  }

  // Quebec (Finances Québec, Parameters of the Personal Income Tax System
  // 2027): $4,112 + $3,653, less 18.75% of family net income over $44,310.
  assertApprox(amount('QC', 44310, 10000), 7765, 0.01, 'QC: both amounts at the threshold');
  assertApprox(amount('QC', 54310, 10000), 7765 - 1875, 0.01, 'QC: one reduction on the total');
  assertApprox(amount('QC', 30000, 1000), 4112 + 1250, 0.01, 'QC: 1.25 × a small retirement income');
  assertApprox(amount('QC', 30000, 10000, 2), 7765 - 0.1875 * (60000 - 44310) / 2, 0.01,
    'QC couple: the reduction is on family income, shared');

  // Indexing: Ontario's pension amount is indexed, the federal one is not;
  // Nova Scotia's age threshold is fixed.
  assertApprox(amount('ON', 0, 50000, 1, 2), 2 * (6475 + 1834), 0.01, 'ON: both amounts indexed');
  assertApprox(amount('FED', 0, 50000, 1, 2), 2 * 9448 + 2000, 0.01, 'Federal: the $2,000 stays');
  assertApprox(amount('NS', 40828, 0, 1, 2), 2 * 6030 - 1500, 0.01, 'NS: the threshold stays');

  // Through the whole tax calculation: $40,000 in Alberta, $20,000 of it
  // pension income. Federal: 14% of (40,000 − 16,879 − 9,448 − 2,000);
  // Alberta: 8% of (40,000 − 23,225 − 6,472 − 1,788).
  const senior = { age: 65, year: 2027, pensionIncome: 20000 };
  const taxes = ca.calculateYearlyTaxes(40000, 0, profile('AB'), 1, 0, senior);
  assertApprox(taxes.federalTax, 0.14 * 11673, 0.01, 'Federal tax at 65 on $40,000');
  assertApprox(taxes.regionalTax, 0.08 * 8515, 0.01, 'Alberta tax at 65 on $40,000');
  const at64 = ca.calculateYearlyTaxes(40000, 0, profile('AB'), 1, 0, { ...senior, age: 64 });
  assertApprox(at64.federalTax, 0.14 * (40000 - 16879), 0.01, 'No senior amounts at 64');
  const couple = ca.calculateYearlyTaxes(80000, 0, profile('AB', true), 1, 0, { ...senior, pensionIncome: 40000 });
  assertApprox(couple.federalTax, 2 * taxes.federalTax, 0.01, 'A couple gets both credits twice');
}

function testEveryProvince(): void {
  section('EVERY PROVINCE AND TERRITORY, 2027, ORDINARY INCOME');
  const incomes = [30000, 95000, 260000];
  const codes = ca.getRegions().map(r => r.code).sort();
  assertApprox(codes.length, 13, 0, '13 provinces and territories offered');
  for (const code of codes) {
    if (!PROVINCES[code]) {
      console.error(`  ✗ ${code}: no transcription in this test`);
      failed++;
      continue;
    }
    console.log(`\n--- ${code} ---`);
    for (const income of incomes) {
      const taxes = ca.calculateYearlyTaxes(income, 0, profile(code), 1);
      const provincial = expectedProvincial(income, code);
      const federal = expectedFederal(income, code);
      assertApprox(taxes.regionalTax, provincial, 0.01, `${code} provincial tax on $${income.toLocaleString()}`);
      assertApprox(taxes.federalTax + taxes.regionalTax, federal + provincial, 0.01,
        `${code} federal + provincial on $${income.toLocaleString()}`);
      assertApprox(taxes.taxableIncome, income, 0.001, `${code} taxable income $${income.toLocaleString()}`);
    }
  }
}

function testFederal(): void {
  section('FEDERAL, 2027');
  // Worked by hand: 60,044 × 14% = 8,406.16; (95,000 − 60,044) × 20.5% =
  // 7,165.98; less 16,879 × 14% = 2,363.06 → 13,209.08.
  assertApprox(calculateFederalIncomeTax(95000, 1), 13209.08, 0.01, 'Federal tax on $95,000 = $13,209.08 (by hand)');
  assertApprox(calculateFederalIncomeTax(95000, 1), expectedFederal(95000, 'ON'), 0.01, 'Federal tax on $95,000 (calculator)');
  // Below the basic personal amount: no tax.
  assertApprox(calculateFederalIncomeTax(16000, 1), 0, 0.001, 'Federal tax on $16,000 = 0 (credit covers it)');
  // At the top of the first bracket: 60,044 × 14% − 2,363.06.
  assertApprox(calculateFederalIncomeTax(60044, 1), 60044 * 0.14 - 16879 * 0.14, 0.01, 'Federal tax at the top of the 14% bracket');
}

function testOntarioSurtax(): void {
  section('ONTARIO SURTAX');
  // taxtips: with only the basic personal amount, the 20% surtax starts at
  // taxable income of $96,892 and the 36% at $114,166.
  assertApprox(basicTax(96892, PROVINCES.ON), 5940, 1, 'Transcription: ON basic tax at $96,892 ≈ the $5,940 threshold');
  assertApprox(basicTax(114166, PROVINCES.ON), 7603, 1, 'Transcription: ON basic tax at $114,166 ≈ the $7,603 threshold');
  assertApprox(calculateProvincialIncomeTax(96892, 'ON', 1), expectedProvincial(96892, 'ON'), 0.01,
    'ON at $96,892 (20% surtax threshold)');
  const justBelow = calculateProvincialIncomeTax(96800, 'ON', 1);
  assertApprox(justBelow, basicTax(96800, PROVINCES.ON) + 750, 0.01, 'ON at $96,800: no surtax yet (and the $750 health premium)');
  const above = calculateProvincialIncomeTax(105000, 'ON', 1);
  const base105 = basicTax(105000, PROVINCES.ON);
  assertApprox(above, base105 + 0.2 * (base105 - 5940) + 750, 0.01, 'ON at $105,000: 20% surtax only');
  // Worked by hand for $260,000:
  //   55,023 × 5.05% = 2,778.66; 55,026 × 9.15% = 5,034.88;
  //   39,951 × 11.16% = 4,458.53; 70,000 × 12.16% = 8,512.00;
  //   40,000 × 13.16% = 5,264.00 → 26,048.07; less 13,261 × 5.05% = 669.68
  //   → basic 25,378.39; surtax 20% × 19,438.39 + 36% × 17,775.39
  //   = 3,887.68 + 6,399.14 → 35,665.21.
  assertApprox(calculateProvincialIncomeTax(260000, 'ON', 1), 35665.21 + 900, 0.02, 'ON tax on $260,000 = $35,665.21 (by hand) + the $900 health premium');
}

function testQuebecAbatement(): void {
  section('QUEBEC ABATEMENT');
  for (const income of [30000, 95000, 260000]) {
    const qc = ca.calculateYearlyTaxes(income, 0, profile('QC'), 1);
    const on = ca.calculateYearlyTaxes(income, 0, profile('ON'), 1);
    assertApprox(qc.federalTax, on.federalTax * (1 - QC_ABATEMENT), 0.01,
      `QC federal tax on $${income.toLocaleString()} = 83.5% of basic federal tax`);
  }
  // By hand: federal 13,209.08 × 0.835 = 11,029.58.
  assertApprox(ca.calculateYearlyTaxes(95000, 0, profile('QC'), 1).federalTax, 11029.58, 0.01,
    'QC federal tax on $95,000 = $11,029.58 (by hand)');
}

function testCapitalGains(): void {
  section('CAPITAL GAINS (50% INCLUSION)');
  // $40,000 of ordinary income and $20,000 of gains: $50,000 taxable.
  const taxes = ca.calculateYearlyTaxes(40000, 20000, profile('AB'), 1);
  assertApprox(taxes.taxableIncome, 50000, 0.001, 'Taxable income includes half the gain');
  assertApprox(taxes.federalTax, expectedFederal(50000, 'AB'), 0.01, 'Federal tax on $50,000 taxable');
  assertApprox(taxes.regionalTax, expectedProvincial(50000, 'AB'), 0.01, 'AB tax on $50,000 taxable');
  // Only gains: $100,000 of gains is $50,000 taxable, same tax.
  const onlyGains = ca.calculateYearlyTaxes(0, 100000, profile('AB'), 1);
  assertApprox(onlyGains.federalTax + onlyGains.regionalTax, taxes.federalTax + taxes.regionalTax, 0.01,
    '$100,000 of gains alone is taxed like $50,000 of income');
}

function testIncomeSplitting(): void {
  section('INCOME SPLITTING (COUPLE)');
  // A couple with $150,000 of income, split evenly: two returns of $75,000.
  const couple = ca.calculateYearlyTaxes(150000, 0, profile('ON', true), 1);
  assertApprox(couple.federalTax, 2 * expectedFederal(75000, 'ON'), 0.01, 'Couple federal tax = 2 × tax on $75,000');
  assertApprox(couple.regionalTax, 2 * expectedProvincial(75000, 'ON'), 0.01, 'Couple ON tax = 2 × tax on $75,000');
  assertApprox(couple.taxableIncome, 150000, 0.001, 'Couple taxable income is the household total');
  const single = ca.calculateYearlyTaxes(150000, 0, profile('ON'), 1);
  const saved = single.federalTax + single.regionalTax - couple.federalTax - couple.regionalTax;
  console.log(`  (splitting $150,000 saves $${saved.toFixed(2)})`);
  assertApprox(saved > 0 ? 1 : 0, 1, 0, 'Splitting lowers the tax');
}

function testOntarioHealthPremium(): void {
  section('ONTARIO HEALTH PREMIUM');
  // The published table's own figures, not the function above.
  const table: [number, number][] = [
    [0, 0], [20000, 0], [22000, 120], [25000, 300], [36000, 300], [37000, 360], [38500, 450],
    [48000, 450], [48300, 525], [48600, 600], [72000, 600], [72300, 675], [72600, 750],
    [200000, 750], [200400, 850], [200600, 900], [1000000, 900],
  ];
  const without = (income: number) => expectedProvincial(income, 'ON') - ontarioHealthPremium(income);
  for (const [income, premium] of table) {
    assertApprox(calculateProvincialIncomeTax(income, 'ON', 1) - without(income), premium, 0.01,
      `Premium on $${income.toLocaleString()} = $${premium}`);
  }
  // Not indexed: the same income pays the same premium at any index factor.
  const indexed = calculateProvincialIncomeTax(60000, 'ON', 2);
  const basic = Math.max(0, bracketTax(60000, PROVINCES.ON.table.map(([max, rate]) => [max * 2, rate])) - PROVINCES.ON.bpa * 2 * 0.0505);
  assertApprox(indexed - basic, 600, 0.01, 'Premium on $60,000 is $600 with brackets indexed ×2');
  // Per person: a couple splitting $90,000 pays two premiums on $45,000.
  const couple = ca.calculateYearlyTaxes(90000, 0, profile('ON', true), 1);
  assertApprox(couple.regionalTax, 2 * (without(45000) + 450), 0.01, 'A couple pays the premium each, on half the income');
  assertApprox(calculateProvincialIncomeTax(60000, 'BC', 1), expectedProvincial(60000, 'BC'), 0.01, 'No premium outside Ontario');
}

testSeniorAmounts();
testOntarioHealthPremium();
testEveryProvince();
testFederal();
testOntarioSurtax();
testQuebecAbatement();
testCapitalGains();
testIncomeSplitting();

console.log(`\n${'='.repeat(60)}\nPROVINCES SUMMARY\n${'='.repeat(60)}`);
console.log(`  ✓ Passed: ${passed}`);
console.log(`  ✗ Failed: ${failed}`);
console.log(`  Total: ${passed + failed}\n${'='.repeat(60)}\n`);
if (failed > 0) process.exit(1);
