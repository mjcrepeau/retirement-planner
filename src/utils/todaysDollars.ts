import type { AccumulationResult, Profile, RetirementResult } from '../types';
import { inflationFactor } from './export/realDollars';
import { effectiveRetirementAge } from './projections';

const scaled = (amounts: Record<string, number>, factor: number): Record<string, number> =>
  Object.fromEntries(Object.entries(amounts).map(([id, amount]) => [id, amount / factor]));

/**
 * Copies of the results with every amount in today's dollars, for the charts.
 * Each year is divided by its own inflation factor, the one the exports list
 * for that row, so a chart agrees with the exports' Real columns and with the
 * Summary. The tables and exports take the engine's nominal results instead.
 */
export function accumulationInTodaysDollars(
  result: AccumulationResult,
  profile: Profile,
  inflationRate: number
): AccumulationResult {
  const atRetirement = inflationFactor(effectiveRetirementAge(profile) - profile.currentAge, inflationRate);
  return {
    yearlyBalances: result.yearlyBalances.map(row => {
      const factor = inflationFactor(row.age - profile.currentAge, inflationRate);
      return {
        ...row,
        balances: scaled(row.balances, factor),
        totalBalance: row.totalBalance / factor,
        contributions: scaled(row.contributions, factor),
        employerContributions: scaled(row.employerContributions, factor),
        salary: row.salary / factor,
      };
    }),
    finalBalances: scaled(result.finalBalances, atRetirement),
    totalAtRetirement: result.totalAtRetirement / atRetirement,
    breakdownByGroup: scaled(result.breakdownByGroup, atRetirement),
    ...(result.finalCostBasis ? { finalCostBasis: scaled(result.finalCostBasis, atRetirement) } : {}),
  };
}

export function retirementInTodaysDollars(
  result: RetirementResult,
  profile: Profile,
  inflationRate: number
): RetirementResult {
  const atRetirement = inflationFactor(effectiveRetirementAge(profile) - profile.currentAge, inflationRate);
  const yearlyWithdrawals = result.yearlyWithdrawals.map(row => {
    const factor = inflationFactor(row.age - profile.currentAge, inflationRate);
    return {
      ...row,
      withdrawals: scaled(row.withdrawals, factor),
      remainingBalances: scaled(row.remainingBalances, factor),
      totalWithdrawal: row.totalWithdrawal / factor,
      governmentBenefitIncome: row.governmentBenefitIncome / factor,
      incomeStreamIncome: row.incomeStreamIncome / factor,
      incomeByStream: scaled(row.incomeByStream, factor),
      grossIncome: row.grossIncome / factor,
      federalTax: row.federalTax / factor,
      stateTax: row.stateTax / factor,
      totalTax: row.totalTax / factor,
      afterTaxIncome: row.afterTaxIncome / factor,
      targetSpending: row.targetSpending / factor,
      rmdAmount: row.rmdAmount / factor,
      reinvestedAmount: row.reinvestedAmount / factor,
      totalRemainingBalance: row.totalRemainingBalance / factor,
      earlyWithdrawalPenalties: row.earlyWithdrawalPenalties.map(p => ({ ...p, amount: p.amount / factor })),
      totalPenalties: row.totalPenalties / factor,
      spendingShortfall: row.spendingShortfall / factor,
    };
  });
  return {
    ...result,
    yearlyWithdrawals,
    lifetimeTaxesPaid: yearlyWithdrawals.reduce((sum, row) => sum + row.totalTax, 0),
    sustainableMonthlyWithdrawal: result.sustainableMonthlyWithdrawal / atRetirement,
    sustainableAnnualWithdrawal: result.sustainableAnnualWithdrawal / atRetirement,
  };
}
