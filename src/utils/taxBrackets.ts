import type { TaxBracket } from '../types';

/**
 * The factor that indexes tax parameters published for `taxDataYear` (the
 * TAX_DATA_YEAR constants) to `calendarYear` at the assumed inflation rate.
 * It counts from the tables' own year, not from today, so a calendar year
 * before the tables' year gets a factor slightly below 1.
 */
export function taxIndexFactor(calendarYear: number, inflationRate: number, taxDataYear: number): number {
  return Math.pow(1 + inflationRate, calendarYear - taxDataYear);
}

/**
 * Scale a bracket table's boundaries by an indexation factor.
 *
 * The projection engine works in nominal (future) dollars while bracket
 * constants are defined in TAX_DATA_YEAR dollars. Both US and Canadian
 * law index brackets, deductions, and basic personal amounts to inflation
 * annually, so projections scale them by taxIndexFactor for the simulated
 * calendar year. A factor of 1 returns the table unchanged.
 */
export function scaleBrackets(brackets: TaxBracket[], factor: number): TaxBracket[] {
  if (factor === 1) return brackets;
  return brackets.map(bracket => ({
    min: bracket.min * factor,
    max: bracket.max === Infinity ? Infinity : bracket.max * factor,
    rate: bracket.rate,
  }));
}
