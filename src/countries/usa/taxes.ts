import type { TaxBracket } from '../../types';
import { scaleBrackets } from '../../utils/taxBrackets';
import {
  TAX_BRACKETS_MFJ,
  TAX_BRACKETS_SINGLE,
  STANDARD_DEDUCTION_MFJ,
  STANDARD_DEDUCTION_SINGLE,
  ADDITIONAL_STANDARD_DEDUCTION_MARRIED,
  ADDITIONAL_STANDARD_DEDUCTION_SINGLE,
  SENIOR_AGE,
  SENIOR_DEDUCTION,
  CAPITAL_GAINS_BRACKETS_MFJ,
  CAPITAL_GAINS_BRACKETS_SINGLE,
  SS_TAXABILITY_THRESHOLDS,
  NIIT_RATE,
  NIIT_THRESHOLDS,
} from './constants';

export function getTaxBrackets(filingStatus?: string): TaxBracket[] {
  return filingStatus === 'married_filing_jointly'
    ? TAX_BRACKETS_MFJ
    : TAX_BRACKETS_SINGLE;
}

export function getStandardDeduction(filingStatus?: string): number {
  return filingStatus === 'married_filing_jointly'
    ? STANDARD_DEDUCTION_MFJ
    : STANDARD_DEDUCTION_SINGLE;
}

/**
 * People on the return who are 65 or older. A joint return is taken as two
 * people of the plan's one age.
 */
function seniorsOnReturn(filingStatus: string | undefined, age: number): number {
  if (age < SENIOR_AGE) return 0;
  return filingStatus === 'married_filing_jointly' ? 2 : 1;
}

/**
 * The additional standard deduction for age 65+, in TAX_DATA_YEAR dollars
 * (0 before 65). It is indexed like the standard deduction.
 */
export function getAdditionalStandardDeduction(filingStatus: string | undefined, age: number): number {
  return seniorsOnReturn(filingStatus, age) * (filingStatus === 'married_filing_jointly'
    ? ADDITIONAL_STANDARD_DEDUCTION_MARRIED
    : ADDITIONAL_STANDARD_DEDUCTION_SINGLE);
}

/**
 * The temporary deduction for seniors (2025–2028), nominal dollars: $6,000 a
 * person, each reduced by 6% of modified AGI over the threshold. Fixed
 * amounts, so there is no indexFactor. Modified AGI is AGI in this model:
 * ordinary income plus capital gains, before any deduction.
 */
export function calculateSeniorDeduction(
  modifiedAGI: number,
  filingStatus: string | undefined,
  age: number,
  year: number
): number {
  if (year < SENIOR_DEDUCTION.firstYear || year > SENIOR_DEDUCTION.lastYear) return 0;
  const threshold = filingStatus === 'married_filing_jointly'
    ? SENIOR_DEDUCTION.phaseOutThresholds.married_filing_jointly
    : SENIOR_DEDUCTION.phaseOutThresholds.single;
  const reduction = SENIOR_DEDUCTION.phaseOutRate * Math.max(0, modifiedAGI - threshold);
  return seniorsOnReturn(filingStatus, age) * Math.max(0, SENIOR_DEDUCTION.amount - reduction);
}

/**
 * Ordinary income that fills the standard deduction (with the additional
 * amount from 65, when an age is given) and the 12% bracket, in
 * TAX_DATA_YEAR dollars: the bracket-fill target for traditional withdrawals.
 * The temporary senior deduction is left out: it isn't indexed, phases out
 * with income, and ends after 2028.
 */
export function getLowBracketFillTarget(filingStatus?: string, age: number = 0): number {
  const bracket12 = getTaxBrackets(filingStatus).find(b => b.rate === 0.12);
  if (!bracket12) throw new Error('No 12% bracket in the US tax brackets');
  return getStandardDeduction(filingStatus) + getAdditionalStandardDeduction(filingStatus, age) + bracket12.max;
}

export function getCapitalGainsBrackets(filingStatus?: string): TaxBracket[] {
  return filingStatus === 'married_filing_jointly'
    ? CAPITAL_GAINS_BRACKETS_MFJ
    : CAPITAL_GAINS_BRACKETS_SINGLE;
}

/**
 * Calculate federal income tax on ordinary income.
 *
 * `indexFactor` scales bracket boundaries for future-year projections
 * (brackets are indexed to inflation under current law); 1 = current year.
 */
export function calculateFederalIncomeTax(
  taxableIncome: number,
  filingStatus?: string,
  indexFactor: number = 1
): number {
  if (taxableIncome <= 0) return 0;

  const brackets = scaleBrackets(getTaxBrackets(filingStatus), indexFactor);
  let tax = 0;
  let remainingIncome = taxableIncome;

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
 * Calculate capital gains tax.
 *
 * `otherTaxableIncome` is gross ordinary income (before the standard
 * deduction). Mirrors the IRS Qualified Dividends and Capital Gain Tax
 * Worksheet: the deduction comes off total income, so any part of it not
 * used up by ordinary income shelters capital gains too. Gains then stack on
 * top of taxable ordinary income.
 *
 * `seniorDeductions` (nominal dollars) adds to the standard deduction.
 */
export function calculateCapitalGainsTax(
  capitalGains: number,
  otherTaxableIncome: number,
  filingStatus?: string,
  indexFactor: number = 1,
  seniorDeductions: number = 0
): number {
  if (capitalGains <= 0) return 0;

  const brackets = scaleBrackets(getCapitalGainsBrackets(filingStatus), indexFactor);
  const standardDeduction = getStandardDeduction(filingStatus) * indexFactor + seniorDeductions;

  const incomeBase = Math.max(0, otherTaxableIncome - standardDeduction);
  const unusedDeduction = Math.max(0, standardDeduction - otherTaxableIncome);

  let tax = 0;
  let remainingGains = Math.max(0, capitalGains - unusedDeduction);
  let currentIncome = incomeBase;

  for (const bracket of brackets) {
    if (remainingGains <= 0) break;

    const roomInBracket = Math.max(0, bracket.max - currentIncome);
    const gainsInBracket = Math.min(remainingGains, roomInBracket);

    if (gainsInBracket > 0 && currentIncome + gainsInBracket > bracket.min) {
      const effectiveGains = Math.min(
        gainsInBracket,
        currentIncome + gainsInBracket - Math.max(bracket.min, currentIncome)
      );
      tax += effectiveGains * bracket.rate;
    }

    currentIncome += gainsInBracket;
    remainingGains -= gainsInBracket;
  }

  return tax;
}

/**
 * Calculate the taxable portion of Social Security benefits using the
 * provisional-income phase-in (IRC §86).
 *
 * Provisional income = other income + 50% of SS benefits. Below the base
 * threshold none of SS is taxable; between base and upper up to 50% phases
 * in; above upper up to 85% phases in.
 *
 * The thresholds are deliberately NOT inflation-indexed — they are frozen
 * by statute — so nominal future incomes are compared against them as-is.
 * Over long horizons this pushes most retirees to the 85% maximum, which
 * matches current law.
 *
 * @param annualSS - Annual Social Security benefits (nominal dollars)
 * @param otherIncome - All other income counted in provisional income
 *   (ordinary income excluding SS, plus capital gains), nominal dollars
 */
export function calculateTaxableSocialSecurity(
  annualSS: number,
  otherIncome: number,
  filingStatus?: string
): number {
  if (annualSS <= 0) return 0;

  const thresholds = filingStatus === 'married_filing_jointly'
    ? SS_TAXABILITY_THRESHOLDS.married_filing_jointly
    : SS_TAXABILITY_THRESHOLDS.single;

  const provisionalIncome = otherIncome + 0.5 * annualSS;

  if (provisionalIncome <= thresholds.base) return 0;

  if (provisionalIncome <= thresholds.upper) {
    return Math.min(0.5 * (provisionalIncome - thresholds.base), 0.5 * annualSS);
  }

  const tier1 = Math.min(0.5 * (thresholds.upper - thresholds.base), 0.5 * annualSS);
  return Math.min(
    0.85 * (provisionalIncome - thresholds.upper) + tier1,
    0.85 * annualSS
  );
}

/**
 * Net Investment Income Tax (IRC §1411): 3.8% of the lesser of net
 * investment income and the excess of modified AGI over the filing-status
 * threshold ($250,000 married filing jointly, $200,000 otherwise).
 *
 * In this model net investment income is the year's realized capital gains
 * (from taxable accounts), and MAGI is AGI: ordinary income (traditional
 * withdrawals, pensions, taxable Social Security, other taxable streams) plus
 * those gains, before the standard deduction.
 *
 * The thresholds are deliberately NOT inflation-indexed — they are fixed by
 * statute, like the Social Security thresholds — so there is no indexFactor.
 *
 * @param capitalGains - Net investment income (nominal dollars)
 * @param ordinaryIncome - Gross ordinary income, before the standard deduction
 */
export function calculateNetInvestmentIncomeTax(
  capitalGains: number,
  ordinaryIncome: number,
  filingStatus?: string
): number {
  if (capitalGains <= 0) return 0;
  const threshold = filingStatus === 'married_filing_jointly'
    ? NIIT_THRESHOLDS.married_filing_jointly
    : NIIT_THRESHOLDS.single;
  const magi = Math.max(0, ordinaryIncome) + capitalGains;
  const excess = magi - threshold;
  if (excess <= 0) return 0;
  return NIIT_RATE * Math.min(capitalGains, excess);
}

/**
 * Calculate total federal income tax (regular tax on ordinary income and
 * capital gains). The Net Investment Income Tax is separate:
 * USConfig.calculateYearlyTaxes adds calculateNetInvestmentIncomeTax.
 * `seniorDeductions` (nominal dollars) adds to the standard deduction.
 */
export function calculateTotalFederalTax(
  ordinaryIncome: number,
  capitalGains: number,
  filingStatus?: string,
  indexFactor: number = 1,
  seniorDeductions: number = 0
): number {
  const standardDeduction = getStandardDeduction(filingStatus) * indexFactor + seniorDeductions;
  const taxableOrdinaryIncome = Math.max(0, ordinaryIncome - standardDeduction);

  const incomeTax = calculateFederalIncomeTax(taxableOrdinaryIncome, filingStatus, indexFactor);
  const capitalGainsTax = calculateCapitalGainsTax(
    capitalGains, ordinaryIncome, filingStatus, indexFactor, seniorDeductions
  );

  return incomeTax + capitalGainsTax;
}
