import type { TaxBracket } from '../../types';
import { scaleBrackets } from '../../utils/taxBrackets';
import {
  FEDERAL_TAX_BRACKETS,
  FEDERAL_BASIC_PERSONAL_AMOUNT,
  PROVINCIAL_TAX_BRACKETS,
  PROVINCIAL_BASIC_PERSONAL_AMOUNTS,
  PROVINCIAL_INDEXATION,
  PROVINCIAL_FIXED_THRESHOLDS,
  ONTARIO_SURTAX,
} from './constants';

/**
 * Calculate tax using progressive brackets
 */
function calculateProgressiveTax(income: number, brackets: TaxBracket[]): number {
  if (income <= 0) return 0;

  let tax = 0;
  let remainingIncome = income;

  for (const bracket of brackets) {
    const bracketWidth = bracket.max - bracket.min;
    const incomeInBracket = Math.min(remainingIncome, bracketWidth);

    if (incomeInBracket <= 0) break;

    tax += incomeInBracket * bracket.rate;
    remainingIncome -= incomeInBracket;
  }

  return tax;
}

/**
 * Apply a basic personal amount as a non-refundable credit: the amount is
 * valued at the lowest bracket rate and reduces tax, but never below zero.
 * (It is NOT a deduction from income, which would value it at the
 * taxpayer's marginal rate.)
 */
function applyBasicPersonalCredit(tax: number, basicPersonalAmount: number, brackets: TaxBracket[]): number {
  const credit = basicPersonalAmount * (brackets[0]?.rate ?? 0);
  return Math.max(0, tax - credit);
}

/**
 * Calculate federal income tax (Canada).
 *
 * `indexFactor` scales bracket boundaries and the basic personal amount for
 * future-year projections (both are indexed to inflation under current law);
 * 1 = current year.
 */
export function calculateFederalIncomeTax(income: number, indexFactor: number = 1): number {
  const brackets = scaleBrackets(FEDERAL_TAX_BRACKETS, indexFactor);
  const tax = calculateProgressiveTax(income, brackets);
  return applyBasicPersonalCredit(tax, FEDERAL_BASIC_PERSONAL_AMOUNT * indexFactor, brackets);
}

/**
 * Index a province's brackets, keeping the thresholds the law fixes.
 *
 * An indexed threshold that grows past a fixed one above it stops there:
 * the fixed thresholds are where the law sets the higher rates, so income
 * above them is taxed at those rates whatever the indexed brackets below
 * have grown to. Brackets squeezed to nothing are dropped.
 */
function indexProvincialBrackets(
  brackets: TaxBracket[],
  indexFactor: number,
  fixedThresholds: number[]
): TaxBracket[] {
  if (fixedThresholds.length === 0) return scaleBrackets(brackets, indexFactor);

  // Upper thresholds, indexed unless fixed, then capped from the top down so
  // they never pass a threshold above them.
  const tops = brackets.map(b =>
    b.max === Infinity || fixedThresholds.includes(b.max) ? b.max : b.max * indexFactor
  );
  for (let i = tops.length - 2; i >= 0; i--) {
    tops[i] = Math.min(tops[i], tops[i + 1]);
  }

  const indexed: TaxBracket[] = [];
  let min = 0;
  brackets.forEach((b, i) => {
    if (tops[i] > min) indexed.push({ min, max: tops[i], rate: b.rate });
    min = Math.max(min, tops[i]);
  });
  return indexed;
}

/**
 * Calculate provincial income tax.
 *
 * `indexFactor` scales brackets and the basic personal amount where the
 * province indexes them in law (PROVINCIAL_INDEXATION); thresholds a
 * province fixes, or a province that doesn't index, stay at the current
 * figures.
 */
export function calculateProvincialIncomeTax(
  income: number,
  provinceCode: string,
  indexFactor: number = 1
): number {
  const brackets = PROVINCIAL_TAX_BRACKETS[provinceCode];
  const basicPersonalAmount = PROVINCIAL_BASIC_PERSONAL_AMOUNTS[provinceCode] || 0;

  if (!brackets) {
    console.warn(`No tax brackets found for province: ${provinceCode}`);
    return 0;
  }

  const provincialIndexFactor = PROVINCIAL_INDEXATION[provinceCode] === 'none' ? 1 : indexFactor;
  const scaledBrackets = indexProvincialBrackets(
    brackets,
    provincialIndexFactor,
    PROVINCIAL_FIXED_THRESHOLDS[provinceCode] ?? []
  );
  const basicTax = applyBasicPersonalCredit(
    calculateProgressiveTax(income, scaledBrackets),
    basicPersonalAmount * provincialIndexFactor,
    scaledBrackets
  );

  // Ontario levies a surtax on basic provincial tax (after non-refundable
  // credits); without it the bracket rates alone substantially understate
  // ON tax at higher incomes. Its thresholds are indexed annually, so scale
  // them like the brackets.
  if (provinceCode === 'ON') {
    const t1 = ONTARIO_SURTAX.threshold1 * indexFactor;
    const t2 = ONTARIO_SURTAX.threshold2 * indexFactor;
    const surtax =
      ONTARIO_SURTAX.rate1 * Math.max(0, basicTax - t1) +
      ONTARIO_SURTAX.rate2 * Math.max(0, basicTax - t2);
    return basicTax + surtax;
  }

  return basicTax;
}

/**
 * Get marginal tax rate (federal + provincial)
 */
export function getMarginalTaxRate(income: number, provinceCode: string): number {
  const federalBrackets = FEDERAL_TAX_BRACKETS;
  const provincialBrackets = PROVINCIAL_TAX_BRACKETS[provinceCode] || [];

  // The basic personal amounts are credits, so they don't shift the
  // brackets: the marginal rate is read straight off income.

  // Find federal marginal rate
  let federalRate = 0;
  for (const bracket of federalBrackets) {
    if (income <= bracket.max) {
      federalRate = bracket.rate;
      break;
    }
  }
  if (federalRate === 0 && federalBrackets.length > 0) {
    federalRate = federalBrackets[federalBrackets.length - 1].rate;
  }

  // Find provincial marginal rate
  let provincialRate = 0;
  for (const bracket of provincialBrackets) {
    if (income <= bracket.max) {
      provincialRate = bracket.rate;
      break;
    }
  }
  if (provincialRate === 0 && provincialBrackets.length > 0) {
    provincialRate = provincialBrackets[provincialBrackets.length - 1].rate;
  }

  return federalRate + provincialRate;
}
