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
  ONTARIO_HEALTH_PREMIUM,
  AGE_AMOUNT_REDUCTION_RATE,
  FEDERAL_SENIOR_CREDITS,
  PROVINCIAL_SENIOR_CREDITS,
  QUEBEC_SENIOR_CREDITS,
  type SeniorCreditAmounts,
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

/** One person's figures for the 65+ credits, nominal dollars. */
export interface SeniorIncome {
  /** Net income: taxable income here, as no other deductions are modeled. */
  netIncome: number;
  /** Income eligible for the pension income amount. */
  pensionIncome: number;
  /** People in the household, each with this same income (1 or 2). */
  householdSize: number;
}

/** The age, pension income and supplementary amounts added together. */
function seniorCreditBase(
  { netIncome, pensionIncome }: SeniorIncome,
  amounts: SeniorCreditAmounts,
  indexFactor: number
): number {
  const threshold = amounts.ageThreshold * (amounts.ageThresholdFixed ? 1 : indexFactor);
  const age = Math.max(
    0,
    amounts.ageAmount * indexFactor - AGE_AMOUNT_REDUCTION_RATE * Math.max(0, netIncome - threshold)
  );
  const pension = Math.min(
    Math.max(0, pensionIncome),
    amounts.pensionAmount * (amounts.pensionIndexed ? indexFactor : 1)
  );
  return age + pension + (amounts.supplement ?? 0) * indexFactor;
}

/** The federal 65+ credit amounts of one person who is 65 or older. */
export function federalSeniorAmount(income: SeniorIncome, indexFactor: number = 1): number {
  return seniorCreditBase(income, FEDERAL_SENIOR_CREDITS, indexFactor);
}

/** A province's 65+ credit amounts for one person who is 65 or older. */
export function provincialSeniorAmount(
  income: SeniorIncome,
  provinceCode: string,
  indexFactor: number = 1
): number {
  const factor = PROVINCIAL_INDEXATION[provinceCode] === 'none' ? 1 : indexFactor;
  if (provinceCode === 'QC') {
    const qc = QUEBEC_SENIOR_CREDITS;
    const amount = qc.ageAmount * factor + Math.min(
      Math.max(0, income.pensionIncome) * qc.retirementIncomeMultiple,
      qc.retirementAmount * factor
    );
    // One reduction per household, on its whole income: each person's share.
    const familyExcess = Math.max(0, income.netIncome * income.householdSize - qc.threshold * factor);
    return Math.max(0, amount - qc.reductionRate * familyExcess / income.householdSize);
  }
  const amounts = PROVINCIAL_SENIOR_CREDITS[provinceCode];
  return amounts ? seniorCreditBase(income, amounts, factor) : 0;
}

/**
 * Apply personal amounts (the basic amount, plus any for seniors) as a
 * non-refundable credit: the amount is valued at the lowest bracket rate and reduces tax, but never below zero.
 * (It is NOT a deduction from income, which would value it at the
 * taxpayer's marginal rate.)
 */
function applyPersonalCredits(tax: number, personalAmounts: number, brackets: TaxBracket[]): number {
  const credit = personalAmounts * (brackets[0]?.rate ?? 0);
  return Math.max(0, tax - credit);
}

/**
 * Calculate federal income tax (Canada).
 *
 * `indexFactor` scales bracket boundaries and the basic personal amount for
 * future-year projections (both are indexed to inflation under current law);
 * 1 = current year. `seniorAmount` (federalSeniorAmount) adds to the basic
 * personal amount, already indexed.
 */
export function calculateFederalIncomeTax(
  income: number,
  indexFactor: number = 1,
  seniorAmount: number = 0
): number {
  const brackets = scaleBrackets(FEDERAL_TAX_BRACKETS, indexFactor);
  const tax = calculateProgressiveTax(income, brackets);
  return applyPersonalCredits(tax, FEDERAL_BASIC_PERSONAL_AMOUNT * indexFactor + seniorAmount, brackets);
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
 * One person's Ontario Health Premium on their taxable income: nothing up
 * to $20,000, then stepping up to $900 past $200,600. Never indexed.
 */
export function calculateOntarioHealthPremium(taxableIncome: number): number {
  let premium = 0;
  for (const step of ONTARIO_HEALTH_PREMIUM) {
    if (taxableIncome <= step.from) break;
    premium = Math.min(step.premium, premium + step.rate * (taxableIncome - step.from));
  }
  return premium;
}

/**
 * Calculate provincial income tax.
 *
 * `indexFactor` scales brackets and the basic personal amount where the
 * province indexes them in law (PROVINCIAL_INDEXATION); thresholds a
 * province fixes, or a province that doesn't index, stay at the current
 * figures. `seniorAmount` (provincialSeniorAmount) adds to the basic
 * personal amount, already indexed. Ontario's includes its surtax and the
 * Ontario Health Premium.
 */
export function calculateProvincialIncomeTax(
  income: number,
  provinceCode: string,
  indexFactor: number = 1,
  seniorAmount: number = 0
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
  const basicTax = applyPersonalCredits(
    calculateProgressiveTax(income, scaledBrackets),
    basicPersonalAmount * provincialIndexFactor + seniorAmount,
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
    // The health premium is not income tax in law, but it is paid with it.
    return basicTax + surtax + calculateOntarioHealthPremium(income);
  }

  return basicTax;
}
