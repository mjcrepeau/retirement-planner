import type { Profile } from '../../types';
import type { BenefitCalculation } from '../index';
import {
  CPP_MAX_MONTHLY,
  CPP_START_AGE_DEFAULT,
  CPP_START_AGE_MIN,
  CPP_START_AGE_MAX,
  CPP_EARLY_REDUCTION_RATE,
  CPP_LATE_INCREASE_RATE,
  OAS_MAX_MONTHLY,
  OAS_START_AGE_DEFAULT,
  OAS_START_AGE_MIN,
  OAS_START_AGE_MAX,
  OAS_DEFERRAL_INCREASE_RATE,
  OAS_AGE_75_INCREASE_AGE,
  OAS_AGE_75_INCREASE_RATE,
  OAS_CLAWBACK_THRESHOLD,
  OAS_CLAWBACK_RATE,
} from './constants';

/** CPP start age within the legal 60-70 range (imported files can hold any number). */
export function clampCPPStartAge(startAge: number): number {
  return Math.min(CPP_START_AGE_MAX, Math.max(CPP_START_AGE_MIN, startAge));
}

/** OAS start age within the legal 65-70 range (imported files can hold any number). */
export function clampOASStartAge(startAge: number): number {
  return Math.min(OAS_START_AGE_MAX, Math.max(OAS_START_AGE_MIN, startAge));
}

/**
 * Calculate CPP benefit based on start age
 * @param startAge - Age when CPP starts; clamped to 60-70
 * @param baseMonthlyAmount - Base CPP amount at age 65
 * @returns Adjusted monthly CPP amount
 */
export function calculateCPPAdjustment(
  startAge: number,
  baseMonthlyAmount: number = CPP_MAX_MONTHLY
): number {
  const monthsFromAge65 = (clampCPPStartAge(startAge) - CPP_START_AGE_DEFAULT) * 12;

  if (monthsFromAge65 < 0) {
    // Early start: reduce by 0.6% per month
    const reductionFactor = 1 + (monthsFromAge65 * CPP_EARLY_REDUCTION_RATE);
    return baseMonthlyAmount * reductionFactor;
  } else if (monthsFromAge65 > 0) {
    // Late start: increase by 0.7% per month (up to age 70)
    const increaseFactor = 1 + (monthsFromAge65 * CPP_LATE_INCREASE_RATE);
    return baseMonthlyAmount * increaseFactor;
  }

  return baseMonthlyAmount;
}

/**
 * Calculate OAS benefit based on start age and, optionally, current age
 * @param startAge - Age when OAS starts; clamped to 65-70
 * @param baseMonthlyAmount - Base OAS amount at age 65
 * @param currentAge - Age in the year being paid. From 75 the pension is
 *   10% higher; omitted, the amount at the start age is returned.
 * @returns Adjusted monthly OAS amount
 */
export function calculateOASAdjustment(
  startAge: number,
  baseMonthlyAmount: number = OAS_MAX_MONTHLY,
  currentAge: number = clampOASStartAge(startAge)
): number {
  const monthsDeferred = (clampOASStartAge(startAge) - OAS_START_AGE_DEFAULT) * 12;

  // Deferral: increase by 0.6% per month
  const deferralFactor = monthsDeferred > 0 ? 1 + monthsDeferred * OAS_DEFERRAL_INCREASE_RATE : 1;

  // The 75+ increase is 10% of the pension as paid, deferral included, so
  // the two multiply.
  const age75Factor = currentAge >= OAS_AGE_75_INCREASE_AGE ? 1 + OAS_AGE_75_INCREASE_RATE : 1;

  return baseMonthlyAmount * deferralFactor * age75Factor;
}

/**
 * Calculate OAS clawback (recovery tax).
 *
 * All amounts are in TODAY'S dollars. OAS_CLAWBACK_THRESHOLD is a
 * TAX_DATA_YEAR figure, so `thresholdIndex` converts it to today's dollars
 * (taxIndexFactor for today's year: below 1 before TAX_DATA_YEAR, above it
 * after). The threshold is indexed to inflation in law, so comparing
 * deflated income against it in today's dollars is equivalent to indexing
 * the threshold to the income's year.
 *
 * @param netIncome - Prior-year taxable income in today's dollars
 * @param oasAmount - Annual OAS in today's dollars
 * @param thresholdIndex - TAX_DATA_YEAR dollars to today's dollars
 * @returns Amount of OAS that must be repaid, in today's dollars
 */
export function calculateOASClawback(netIncome: number, oasAmount: number, thresholdIndex = 1): number {
  const threshold = OAS_CLAWBACK_THRESHOLD * thresholdIndex;
  if (netIncome <= threshold) return 0;

  // 15% of the excess, capped at the OAS actually received. The point of
  // full elimination is not a fixed income: it depends on the pension size
  // (larger for deferred OAS, and from 75, which callers include in
  // `oasAmount`), so it falls out of this cap rather than being tested
  // directly.
  const excessIncome = netIncome - threshold;
  const clawback = excessIncome * OAS_CLAWBACK_RATE;

  return Math.min(clawback, oasAmount);
}

/**
 * A CPP or OAS entry. `annualAmount` / `monthlyAmount` are what is paid
 * (OAS net of the clawback); the extra fields say which benefit it is and,
 * for OAS, the pension before the clawback and the clawback itself, all in
 * today's dollars. Callers that only know BenefitCalculation read it as
 * before.
 */
export interface CanadianBenefitCalculation extends BenefitCalculation {
  benefit: 'cpp' | 'oas';
  /** Annual amount before the OAS clawback (equal to annualAmount for CPP). */
  grossAnnualAmount: number;
  /** Annual OAS recovery tax (0 for CPP). */
  clawback: number;
}

/**
 * Calculate CPP and OAS benefits for a given year.
 *
 * Returns amounts in today's dollars; the engine inflates them afterwards.
 *
 * @param meansTestIncome - Prior-year taxable income in TODAY'S dollars,
 *   used for the OAS clawback. Passing nominal future-year income here
 *   would overstate the clawback badly for long horizons.
 */
export function calculateCanadianRetirementBenefits(
  profile: Profile,
  currentAge: number,
  meansTestIncome: number,
  thresholdIndex = 1
): CanadianBenefitCalculation[] {
  const benefits: CanadianBenefitCalculation[] = [];

  // CPP Calculation
  // Using socialSecurityBenefit and socialSecurityStartAge as CPP fields. A
  // missing start age is 65, as the form shows it (and as OAS does below).
  const cppStartAge = clampCPPStartAge(profile.socialSecurityStartAge || CPP_START_AGE_DEFAULT);
  if (profile.socialSecurityBenefit && currentAge >= cppStartAge) {
    const baseMonthly = profile.socialSecurityBenefit / 12; // Assume stored as annual
    const adjustedMonthly = calculateCPPAdjustment(cppStartAge, baseMonthly);

    benefits.push({
      age: currentAge,
      monthlyAmount: adjustedMonthly,
      annualAmount: adjustedMonthly * 12,
      benefit: 'cpp',
      grossAnnualAmount: adjustedMonthly * 12,
      clawback: 0,
    });
  }

  // OAS Calculation
  // Using secondaryBenefitStartAge and secondaryBenefitAmount for OAS
  const oasStartAge = clampOASStartAge(profile.secondaryBenefitStartAge || OAS_START_AGE_DEFAULT);
  // Only an unset amount falls back to the maximum; an explicit 0 (e.g. not
  // eligible for OAS) means no OAS.
  const oasBaseMonthly = profile.secondaryBenefitAmount !== undefined
    ? profile.secondaryBenefitAmount / 12
    : OAS_MAX_MONTHLY;

  if (currentAge >= oasStartAge) {
    // Gross pension for this age (deferral and 75+ increase), before the
    // clawback, so the clawback is capped at the larger pension.
    const adjustedOASMonthly = calculateOASAdjustment(oasStartAge, oasBaseMonthly, currentAge);
    const annualOAS = adjustedOASMonthly * 12;

    // Calculate clawback. The recovery tax is per person: a couple splitting
    // income is tested on half the household's income.
    const ownIncome = profile.incomeSplitting ? meansTestIncome / 2 : meansTestIncome;
    const clawback = calculateOASClawback(ownIncome, annualOAS, thresholdIndex);
    const netOAS = annualOAS - clawback;

    // Kept even when fully clawed back (paying 0), so the clawback is
    // still reported.
    if (annualOAS > 0) {
      benefits.push({
        age: currentAge,
        monthlyAmount: netOAS / 12,
        annualAmount: netOAS,
        benefit: 'oas',
        grossAnnualAmount: annualOAS,
        clawback,
      });
    }
  }

  return benefits;
}
