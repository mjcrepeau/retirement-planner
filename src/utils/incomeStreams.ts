import type { IncomeStream, IncomeTaxTreatment } from '../types';

export interface IncomeStreamResult {
  totalIncome: number;
  byTaxTreatment: Record<IncomeTaxTreatment, number>;
  byStream: Record<string, number>;
}

/** True when the stream is paying at this age. */
export function isStreamActive(stream: IncomeStream, age: number): boolean {
  return age >= stream.startAge && (stream.endAge === undefined || age <= stream.endAge);
}

/**
 * Calculate income from income streams for a given age, in nominal dollars.
 *
 * Streams that rise with inflation (the default) hold their amount in today's
 * dollars, so they are scaled by `inflationMultiplier` (the price level
 * relative to today). Streams with `inflationAdjusted: false` pay their
 * amount as a fixed nominal payment. With the default multiplier of 1 every
 * amount comes back unscaled.
 */
export function calculateIncomeStreamBenefits(
  incomeStreams: IncomeStream[],
  age: number,
  inflationMultiplier: number = 1
): IncomeStreamResult {
  const byTaxTreatment: Record<IncomeTaxTreatment, number> = {
    social_security: 0,
    fully_taxable: 0,
    other_income: 0,
    tax_free: 0,
  };
  const byStream: Record<string, number> = {};

  let totalIncome = 0;

  for (const stream of incomeStreams) {
    if (!isStreamActive(stream, age)) continue;
    const scale = stream.inflationAdjusted === false ? 1 : inflationMultiplier;
    const annualAmount = stream.monthlyAmount * 12 * scale;
    totalIncome += annualAmount;
    byTaxTreatment[stream.taxTreatment] += annualAmount;
    byStream[stream.id] = annualAmount;
  }

  return { totalIncome, byTaxTreatment, byStream };
}
