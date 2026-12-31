import {
  Account,
  Profile,
  Assumptions,
  AccumulationResult,
  RetirementResult,
  YearlyWithdrawal,
  getTaxTreatment,
  isTraditional,
  type TaxTreatment,
} from '../types';
import type { IncomeStream } from '../types';
import {
  calculateTotalFederalTax,
  calculateStateTax,
  getStandardDeduction,
} from './taxes';
import {
  getRMDDivisor,
  getRMDStartAge,
  SHORTFALL_TOLERANCE,
  TAX_DATA_YEAR,
  currentCalendarYear,
} from './constants';
import { TAX_DATA_YEAR as CA_TAX_DATA_YEAR } from '../countries/canada/constants';
import { taxIndexFactor } from './taxBrackets';
import { getLowBracketFillTarget as getUSLowBracketFillTarget } from '../countries/usa/taxes';
import type { CountryConfig } from '../countries';
import { calculatePenalties, type AccountWithdrawal } from './penaltyCalculator';
import { getDefaultWithdrawalAge, getMaxWithdrawalAge } from './withdrawalDefaults';
import { calculateIncomeStreamBenefits } from './incomeStreams';
import { spendingAtAge, spendsAmount } from './spending';
import { effectiveRetirementAge } from './projections';
import { createReinvestmentAccount, findReinvestmentAccount } from './reinvestment';

interface AccountState {
  id: string;
  type: Account['type'];
  balance: number;
  costBasis: number; // For taxable accounts, tracks original investment
}

/**
 * Fraction of a taxable-account withdrawal that is realized gain, from the
 * account's current (pre-withdrawal) balance and basis. A basis of 0 means
 * the whole balance is gain. (An unknown basis never reaches here: an
 * unset Account.costBasis is resolved to the full balance at initialization.)
 */
function taxableGainRatio(acc: AccountState): number {
  if (acc.balance <= 0) return 0;
  return Math.min(1, Math.max(0, 1 - acc.costBasis / acc.balance));
}

/**
 * Calculate Required Minimum Distribution for traditional accounts
 * Uses country-specific logic if CountryConfig provided
 */
function calculateRMD(
  age: number,
  traditionalBalance: number,
  accountType: string,
  birthYear: number,
  countryConfig?: CountryConfig
): number {
  if (countryConfig) {
    return countryConfig.getMinimumWithdrawal(age, traditionalBalance, accountType, birthYear);
  }
  // Fallback to US RMD logic (SECURE 2.0: start age depends on birth year)
  if (age < getRMDStartAge(birthYear)) return 0;
  const divisor = getRMDDivisor(age);
  if (divisor <= 0) return 0;
  return traditionalBalance / divisor;
}

/**
 * The age an account can be drawn from: its configured start age, or the
 * default for its type. An account with a minimum withdrawal (US RMDs,
 * Canadian RRIF minimums) is always available from that minimum's start age,
 * even if a later age was configured (the form prevents that, but an
 * imported file may not), so the minimum can be taken from it.
 */
function accountStartAge(
  account: Account,
  retirementAge: number,
  birthYear: number,
  countryConfig?: CountryConfig
): number {
  const configured = account.withdrawalRules?.startAge ??
    (countryConfig
      ? getDefaultWithdrawalAge(account, retirementAge, countryConfig, birthYear)
      : retirementAge);
  const minimumStartAge = countryConfig
    ? getMaxWithdrawalAge(account, Infinity, countryConfig, birthYear, retirementAge)
    : isTraditional(account.type) ? getRMDStartAge(birthYear) : Infinity;
  return Math.min(configured, minimumStartAge);
}

/**
 * Filter accounts by withdrawal availability based on age
 */
function getAvailableAccounts(
  accountStates: AccountState[],
  accounts: Account[],
  currentAge: number,
  retirementAge: number,
  birthYear: number,
  countryConfig?: CountryConfig
): AccountState[] {
  return accountStates.filter(state => {
    // Find the full account object to get withdrawal rules
    const account = accounts.find(a => a.id === state.id);
    if (!account) return true; // If we can't find it, allow withdrawal
    return currentAge >= accountStartAge(account, retirementAge, birthYear, countryConfig);
  });
}

/**
 * Simulate retirement withdrawals with tax-optimized strategy
 */
export function calculateWithdrawals(
  planAccounts: Account[],
  planProfile: Profile,
  assumptions: Assumptions,
  accumulationResult: AccumulationResult,
  countryConfig?: CountryConfig,
  incomeStreams?: IncomeStream[],
  /** Risk modeling: multiplies the growth of the year i years from now (see calculateAccumulation). */
  growthFactors?: readonly number[],
  /** Risk modeling: end with the year that runs out, when only portfolioDepletionAge is wanted. */
  stopWhenShort = false
): RetirementResult {
  // An already-retired plan (retirement age in the past) starts drawing
  // today; everything below, account start-age defaults included, uses it.
  const profile: Profile = { ...planProfile, retirementAge: effectiveRetirementAge(planProfile) };
  const retirementYears = profile.lifeExpectancy - profile.retirementAge;
  const currentYear = currentCalendarYear();
  const retirementStartYear = currentYear + (profile.retirementAge - profile.currentAge);
  // Birth year determines the RMD start age (US SECURE 2.0: 73 vs 75).
  // Estimated from today's age, as birthYearFromAge does.
  const birthYear = currentYear - profile.currentAge;
  // Tax tables are published for their own year, so they're indexed from it.
  const taxDataYear = countryConfig?.code === 'CA' ? CA_TAX_DATA_YEAR : TAX_DATA_YEAR;

  // The plan's accounts, joined by a generated taxable one if minimum
  // withdrawals have to be reinvested and the plan has none.
  let accounts = planAccounts;
  const planReinvestmentAccount = findReinvestmentAccount(planAccounts);
  const reinvestmentAccount = planReinvestmentAccount ?? createReinvestmentAccount(countryConfig);

  // Initialize account states with final balances from accumulation
  const accountStates: AccountState[] = accounts.map(account => {
    const finalBalance = accumulationResult.finalBalances[account.id] || 0;
    // Taxable accounts: cost basis tracked through accumulation (starting
    // basis + contributions). Fall back to the account's own basis — or its
    // full balance — for results without an accumulation phase. Basis can be
    // above the balance (a market fall just before retirement) and stays so:
    // taxableGainRatio counts no gain until the balance is back above it.
    const trackedBasis =
      accumulationResult.finalCostBasis?.[account.id] ??
      account.costBasis ??
      account.balance;
    return {
      id: account.id,
      type: account.type,
      balance: finalBalance,
      costBasis: getTaxTreatment(account.type) === 'taxable'
        ? trackedBasis
        : 0,
    };
  });

  const totalPortfolio = accumulationResult.totalAtRetirement;
  // Spending is either the withdrawal rate times the portfolio (pre-tax,
  // then grown with inflation) or an after-tax amount in today's dollars,
  // set again each year from the spending steps.
  // Spending changes count only after the plan's retirement age, the rule
  // the form applies; one dated at or before it is ignored rather than
  // replacing the base amount. (In an already-retired plan a change dated
  // between that age and today is in effect now, so it still applies.)
  const spendingIsAfterTax = spendsAmount(assumptions);
  let targetSpending = spendingIsAfterTax
    ? spendingAtAge(assumptions, profile.retirementAge, planProfile.retirementAge) *
      Math.pow(1 + assumptions.inflationRate, profile.retirementAge - profile.currentAge)
    : totalPortfolio * assumptions.safeWithdrawalRate;
  const firstYearSpending = targetSpending;

  // Taxable income from the previous simulated year, expressed in TODAY'S
  // dollars, used for benefit means-testing (e.g., OAS clawback). It is
  // compared with thresholds also put in today's dollars (below), so the
  // units match; the thresholds are indexed to inflation in law. For the
  // first retirement year, approximate using that year's target spending.
  const retirementInflationMultiplier = Math.pow(
    1 + assumptions.inflationRate,
    profile.retirementAge - profile.currentAge
  );
  let previousYearTaxableIncomeToday = targetSpending / retirementInflationMultiplier;
  // Means-test thresholds (the OAS clawback's) are TAX_DATA_YEAR figures;
  // this puts them in today's dollars too, like the income they're tested
  // against.
  const meansTestThresholdIndex = taxIndexFactor(currentYear, assumptions.inflationRate, taxDataYear);

  // Portion of government retirement benefit income (Social Security,
  // CPP/OAS) that counts as taxable income. US: 85%, Canada: 100%.
  const governmentBenefitTaxableRate = countryConfig
    ? countryConfig.getGovernmentBenefitTaxableRate()
    : 0.85;

  const yearlyWithdrawals: YearlyWithdrawal[] = [];
  let lifetimeTaxesPaid = 0;
  let portfolioDepletionAge: number | null = null;
  const accountDepletionAges: Record<string, number | null> = {};

  accounts.forEach(account => {
    accountDepletionAges[account.id] = null;
  });

  for (let i = 0; i <= retirementYears; i++) {
    const age = profile.retirementAge + i;
    const year = retirementStartYear + i;

    // Price level relative to today: scales spending, benefits and income
    // streams, which are entered in today's dollars.
    const yearsFromNow = age - profile.currentAge;
    const inflationMultiplier = Math.pow(1 + assumptions.inflationRate, yearsFromNow);
    // Tax brackets, deductions and the bracket-fill target are TAX_DATA_YEAR
    // values, indexed to this calendar year.
    const taxIndex = taxIndexFactor(year, assumptions.inflationRate, taxDataYear);
    if (spendingIsAfterTax) {
      targetSpending = spendingAtAge(assumptions, age, planProfile.retirementAge) * inflationMultiplier;
    }

    // Calculate government retirement benefits (Social Security, CPP/OAS, etc.)
    let governmentBenefits = 0;
    // This year's benefit clawback (OAS recovery tax), in today's dollars.
    let clawbackToday = 0;
    if (countryConfig) {
      // Use the prior simulated year's taxable income, in today's dollars,
      // for means-testing (e.g., OAS clawback). For the first retirement
      // year, this is approximated using that year's target spending.
      const benefits = countryConfig.calculateRetirementBenefits(
        profile, age, previousYearTaxableIncomeToday, meansTestThresholdIndex
      );
      governmentBenefits = benefits.reduce((sum, b) => sum + b.annualAmount, 0);
      clawbackToday = benefits.reduce((sum, b) => sum + (b.clawback ?? 0), 0);
      // Adjust for inflation
      governmentBenefits *= inflationMultiplier;
    } else {
      // Fallback to US Social Security
      if (
        profile.socialSecurityBenefit &&
        profile.socialSecurityStartAge &&
        age >= profile.socialSecurityStartAge
      ) {
        governmentBenefits = profile.socialSecurityBenefit * inflationMultiplier;
      }
    }
    const governmentBenefitIncome = governmentBenefits;

    // Calculate user-defined income stream benefits
    // Nominal amounts: inflation-adjusted streams are scaled from today's
    // dollars, fixed ones pay their stated amount.
    const streamResult = calculateIncomeStreamBenefits(
      incomeStreams || [],
      age,
      inflationMultiplier
    );
    const inflatedStreamIncome = streamResult.totalIncome;
    const inflatedStreamByTax = streamResult.byTaxTreatment;

    const totalRetirementIncome = governmentBenefitIncome + inflatedStreamIncome;

    // Calculate minimum required withdrawals (RMD/RRIF) for each traditional account
    // NOTE: Per IRS rules, RMDs are calculated per-account, not on total balance.
    // Each account's RMD is based on that account's prior year-end balance.
    // This is also correct for Canadian RRIF minimums.
    // Use country config for traditional detection if available
    const isTraditionalAccount = (type: string) =>
      countryConfig ? countryConfig.isTraditionalAccount(type) : isTraditional(type);
    let totalMinimumWithdrawal = 0;
    const minimumByAccount: Record<string, number> = {};
    accountStates
      .filter(acc => isTraditionalAccount(acc.type))
      .forEach(acc => {
        const minWithdrawal = calculateRMD(age, acc.balance, acc.type, birthYear, countryConfig);
        if (minWithdrawal > 0) minimumByAccount[acc.id] = minWithdrawal;
        totalMinimumWithdrawal += minWithdrawal;
      });
    const rmdAmount = totalMinimumWithdrawal;

    // Pre-compute non-portfolio taxable income for bracket-filling logic.
    // This uses the flat maximum rate for benefit income (US: 85%) as a
    // planning ESTIMATE — the exact US taxable portion depends on the
    // year's other income (provisional-income phase-in), which isn't known
    // until withdrawals are decided. Slightly overestimating here just
    // makes the bracket-fill step a touch conservative.
    const nonPortfolioTaxableIncome =
      governmentBenefitIncome * governmentBenefitTaxableRate +
      inflatedStreamByTax.social_security * 0.85 +
      inflatedStreamByTax.fully_taxable +
      inflatedStreamByTax.other_income;

    // One trial of the year: withdraw for `spendingNeed`, then tax it. It
    // works on copies of the balances so the "amount" spending mode can try
    // again with the tax added to the need; the chosen trial is committed.
    const simulateYear = (spendingNeed: number) => {
      const states = accountStates.map(acc => ({ ...acc }));
      const depletionAges = { ...accountDepletionAges };
      // Tax-optimized withdrawal strategy
      const withdrawals = performTaxOptimizedWithdrawal(
        states,
        accounts,  // NEW: pass full accounts array
        spendingNeed,
        minimumByAccount,
        totalRetirementIncome,
        profile,
        depletionAges,
        age,
        birthYear,
        countryConfig,
        nonPortfolioTaxableIncome,
        taxIndex
      );

      // Calculate early withdrawal penalties
      const penalties = countryConfig
        ? calculatePenalties(withdrawals.accountWithdrawals, age, countryConfig)
        : [];
      const totalPenalties = penalties.reduce((sum, p) => sum + p.amount, 0);

      // Calculate taxes using country-specific logic
      // Income streams: per-bucket tax rules
      const pensionTaxable = inflatedStreamByTax.fully_taxable;
      const otherIncomeTaxable = inflatedStreamByTax.other_income;
      // tax_free: excluded from taxable income

      const capitalGains = withdrawals.taxableGains;

      // Exact taxable portion of benefit income, now that this year's
      // withdrawals are known. (The bracket-fill step above used the flat
      // 85% ESTIMATE via nonPortfolioTaxableIncome; the US provisional-income
      // phase-in depends on other income, which wasn't known yet at that
      // point.) US: 0% → 50% → 85% phase-in against frozen thresholds;
      // Canada: CPP/OAS 100%, social_security streams at the 85% treaty rate.
      const taxYear = (traditionalWithdrawal: number) => {
        const otherIncomeForBenefitTax = traditionalWithdrawal +
          pensionTaxable + otherIncomeTaxable + capitalGains;
        const benefitTaxable = countryConfig
          ? countryConfig.getTaxableGovernmentBenefits(
              governmentBenefitIncome,
              inflatedStreamByTax.social_security,
              otherIncomeForBenefitTax,
              profile
            )
          : (governmentBenefitIncome + inflatedStreamByTax.social_security) * 0.85;

        const ordinaryIncome = traditionalWithdrawal +
          benefitTaxable + pensionTaxable + otherIncomeTaxable;

        let federalTax: number;
        let stateTax: number;
        let yearTaxableIncome: number;

        if (countryConfig) {
          // Use the country's consolidated tax calculation, which handles
          // capital gains stacking, inclusion rates, and regional tax rules.
          // Brackets/deductions are indexed from their tables' year.
          const taxes = countryConfig.calculateYearlyTaxes(
            ordinaryIncome,
            capitalGains,
            profile,
            taxIndex,
            benefitTaxable,
            {
              age,
              year,
              // Registered withdrawals from 65 are taken as RRIF income, which
              // counts as pension income (an RRSP can be moved to a RRIF at
              // any age). US Social Security paid to a Canadian counts too,
              // at its taxable share; CPP and OAS don't.
              pensionIncome: traditionalWithdrawal + pensionTaxable +
                inflatedStreamByTax.social_security * 0.85,
            }
          );
          federalTax = taxes.federalTax;
          stateTax = taxes.regionalTax;
          yearTaxableIncome = taxes.taxableIncome;
        } else {
          // Fallback to US logic (without the 65+ deductions)
          federalTax = calculateTotalFederalTax(
            ordinaryIncome,
            capitalGains,
            profile.filingStatus || 'single',
            taxIndex
          );
          // Most states don't tax Social Security.
          stateTax = calculateStateTax(
            ordinaryIncome - benefitTaxable + capitalGains -
              getStandardDeduction(profile.filingStatus || 'single') * taxIndex,
            profile.stateTaxRate || 0
          );
          yearTaxableIncome = ordinaryIncome + capitalGains;
        }
        return { federalTax, stateTax, yearTaxableIncome };
      };
      const { federalTax, stateTax, yearTaxableIncome } = taxYear(withdrawals.traditionalWithdrawal);
      const totalTax = federalTax + stateTax + totalPenalties;

      // The part of the minimum withdrawals beyond the year's need goes into
      // a taxable account. In the amount mode the need already includes the
      // whole tax bill. A withdrawal-rate target is before tax, so the tax
      // the excess itself caused comes out of the excess, not out of
      // spending. (Never less than none: Quebec's retirement income credit
      // can make a little more pension income lower the tax.)
      let reinvestedAmount = withdrawals.excessMinimum;
      if (reinvestedAmount > 0 && !spendingIsAfterTax) {
        const without = taxYear(withdrawals.traditionalWithdrawal - reinvestedAmount);
        const taxOnExcess = Math.max(0, federalTax + stateTax - without.federalTax - without.stateTax);
        reinvestedAmount = Math.max(0, reinvestedAmount - taxOnExcess);
      }
      if (reinvestedAmount > 0) {
        let target = states.find(acc => acc.id === reinvestmentAccount.id);
        if (!target) {
          target = { id: reinvestmentAccount.id, type: reinvestmentAccount.type, balance: 0, costBasis: 0 };
          states.push(target);
          withdrawals.byAccount[target.id] = 0;
        }
        target.balance += reinvestedAmount;
        target.costBasis += reinvestedAmount; // Already taxed
        depletionAges[target.id] = null; // Holds money again
      }

      // Apply investment returns to remaining balances
      states.forEach(acc => {
        acc.balance *= (1 + assumptions.retirementReturnRate) * (growthFactors?.[yearsFromNow] ?? 1);
      });

      return {
        spendingNeed,
        states,
        depletionAges,
        withdrawals,
        penalties,
        totalPenalties,
        federalTax,
        stateTax,
        totalTax,
        yearTaxableIncome,
        reinvestedAmount,
      };
    };

    // "% of portfolio" spending is a pre-tax target. A spending amount is
    // what you spend after tax, so the withdrawal must also cover the tax it
    // causes: add the tax to the need and rerun until it settles. Each pass
    // only adds tax on the extra withdrawal, so the gap shrinks by the
    // marginal rate each pass. At very high marginal rates (penalty, state
    // tax and Social Security phase-in together) that is too slow, so once
    // a pass shrinks the gap by less than 30% it steps by the secant of the
    // last two passes instead, kept inside the range known to hold the
    // answer.
    let trial = simulateYear(targetSpending);
    if (spendingIsAfterTax) {
      // gap > 0: the need doesn't yet cover spending plus its tax.
      let previous: { need: number; gap: number } | null = null;
      let below = -Infinity; // Largest need known to fall short
      let above = Infinity; // Smallest need known to overshoot
      for (let pass = 0; pass < 40; pass++) {
        const need = trial.spendingNeed;
        const gap = targetSpending + trial.totalTax - need;
        if (Math.abs(gap) < 0.5) break;
        if (gap > 0) below = Math.max(below, need);
        else above = Math.min(above, need);

        let next = need + gap; // Fixed-point step: spending plus this tax
        if (previous && Math.abs(gap) > 0.7 * Math.abs(previous.gap)) {
          const slope = (gap - previous.gap) / (need - previous.need);
          if (Number.isFinite(slope) && slope < 0) next = need - gap / slope;
        }
        if (!(next > below && next < above)) {
          next = Number.isFinite(above) && Number.isFinite(below) ? (below + above) / 2 : need + gap;
        }
        previous = { need, gap };
        trial = simulateYear(next);
      }
    }

    // Commit the chosen trial.
    if (trial.states.length > accountStates.length) accounts = [...planAccounts, reinvestmentAccount];
    accountStates.splice(0, accountStates.length, ...trial.states);
    Object.assign(accountDepletionAges, trial.depletionAges);
    const {
      withdrawals,
      penalties,
      totalPenalties,
      federalTax,
      stateTax,
      totalTax,
      yearTaxableIncome,
      reinvestedAmount,
    } = trial;
    lifetimeTaxesPaid += totalTax;

    // The portfolio runs out in the first year it fails to cover spending
    // by more than rounding. An empty portfolio with spending covered by
    // income has not run out (accountDepletionAges tracks empty accounts).
    const shortfall = withdrawals.shortfall > SHORTFALL_TOLERANCE ? withdrawals.shortfall : 0;
    if (shortfall > 0 && portfolioDepletionAge === null) {
      portfolioDepletionAge = age;
      if (stopWhenShort) break;
    }

    const grossWithdrawal = withdrawals.total;
    const grossIncome = grossWithdrawal + governmentBenefitIncome + inflatedStreamIncome;
    const afterTaxIncome = grossIncome - totalTax;

    // Record the year's data
    const remainingBalances: Record<string, number> = {};
    accountStates.forEach(acc => {
      remainingBalances[acc.id] = acc.balance;
    });

    yearlyWithdrawals.push({
      age,
      year,
      withdrawals: withdrawals.byAccount,
      remainingBalances,
      totalWithdrawal: grossWithdrawal,
      governmentBenefitIncome,
      incomeStreamIncome: inflatedStreamIncome,
      incomeByStream: streamResult.byStream,
      grossIncome,
      federalTax,
      stateTax,
      totalTax,
      afterTaxIncome,
      targetSpending,
      rmdAmount,
      reinvestedAmount,
      totalRemainingBalance: accountStates.reduce((sum, acc) => sum + acc.balance, 0),
      earlyWithdrawalPenalties: penalties,
      totalPenalties,
      spendingShortfall: shortfall,
    });

    // Track this year's taxable income, deflated to today's dollars, for
    // next year's benefit means-testing (e.g., OAS clawback). Taxable
    // income — not gross — so tax-free withdrawals (TFSA, Roth) don't
    // trigger clawback. The recovery tax is assessed on net income before
    // its own repayment is deducted, i.e. with the whole pension, but the
    // taxable income above holds only the OAS left after the clawback, so
    // add the clawback back. (Without it the next year's clawback is
    // understated and swings from year to year.) A couple splitting income
    // is tested on half of this household figure, which is then half the
    // household income with the whole pension in it.
    previousYearTaxableIncomeToday = yearTaxableIncome / inflationMultiplier + clawbackToday;

    // Inflate target spending for next year
    targetSpending *= (1 + assumptions.inflationRate);
  }

  // Sustainable withdrawal amounts at retirement, in nominal (future) dollars.
  // Callers that present "today's dollars" must deflate by inflation over the
  // years to retirement — see SummaryCards.
  // In the amount mode this is the first year's spending, after tax.
  const sustainableAnnualWithdrawal = spendingIsAfterTax
    ? firstYearSpending
    : totalPortfolio * assumptions.safeWithdrawalRate;
  const sustainableMonthlyWithdrawal = sustainableAnnualWithdrawal / 12;

  return {
    yearlyWithdrawals,
    portfolioDepletionAge,
    lifetimeTaxesPaid,
    sustainableMonthlyWithdrawal,
    sustainableAnnualWithdrawal,
    accountDepletionAges,
    ...(accounts !== planAccounts ? { reinvestmentAccount } : {}),
  };
}

interface WithdrawalResult {
  total: number;
  traditionalWithdrawal: number;
  rothWithdrawal: number;
  taxableWithdrawal: number;
  taxableGains: number;
  hsaWithdrawal: number;
  byAccount: Record<string, number>;
  accountWithdrawals: AccountWithdrawal[];  // NEW: for penalty calculation
  shortfall: number; // Unmet spending need after every withdrawal source is exhausted
  excessMinimum: number; // Part of the RMDs/RRIF minimums beyond the year's need
}

/**
 * Perform tax-optimized withdrawal strategy:
 * 1. Take required RMDs from traditional accounts
 * 2. Fill low tax brackets with additional traditional withdrawals
 * 3. Use Roth for remaining needs (tax-free)
 * 4. Use taxable if more is needed
 */
function performTaxOptimizedWithdrawal(
  accountStates: AccountState[],
  accounts: Account[],  // NEW: need full account objects
  targetSpending: number,
  /** Each account's minimum withdrawal (RMD, RRIF minimum) for the year. */
  minimumByAccount: Record<string, number>,
  totalRetirementIncome: number,
  profile: Profile,
  accountDepletionAges: Record<string, number | null>,
  age: number,
  birthYear: number,
  countryConfig?: CountryConfig,
  nonPortfolioTaxableIncome?: number,
  taxIndex: number = 1
): WithdrawalResult {
  const result: WithdrawalResult = {
    total: 0,
    traditionalWithdrawal: 0,
    rothWithdrawal: 0,
    taxableWithdrawal: 0,
    taxableGains: 0,
    hsaWithdrawal: 0,
    byAccount: {},
    accountWithdrawals: [],  // NEW
    shortfall: 0,
    excessMinimum: 0,
  };

  accountStates.forEach(acc => {
    result.byAccount[acc.id] = 0;
  });

  // Helper to record withdrawals for penalty calculation
  const recordWithdrawal = (acc: AccountState, amount: number) => {
    const account = accounts.find(a => a.id === acc.id);
    if (account && amount > 0) {
      result.accountWithdrawals.push({
        accountId: acc.id,
        accountName: account.name,
        accountType: acc.type,
        amount,
      });
    }
  };

  // How much do we need after all retirement income (government benefits + income streams)?
  let remainingNeed = Math.max(0, targetSpending - totalRetirementIncome);

  // Filter to only available accounts
  const availableAccounts = getAvailableAccounts(
    accountStates,
    accounts,
    age,
    profile.retirementAge,
    birthYear,
    countryConfig
  );

  // Get account groups from available accounts only
  const isTraditionalAccount = (type: string) =>
    countryConfig ? countryConfig.isTraditionalAccount(type) : isTraditional(type);
  const traditionalAccounts = availableAccounts.filter(acc => isTraditionalAccount(acc.type));
  const rothAccounts = availableAccounts.filter(acc =>
    getTaxTreatment(acc.type) === 'roth'
  );
  const taxableAccounts = availableAccounts.filter(acc =>
    getTaxTreatment(acc.type) === 'taxable'
  );
  const hsaAccounts = availableAccounts.filter(acc =>
    getTaxTreatment(acc.type) === 'hsa'
  );

  // Step 1: Take each account's minimum (RMD, RRIF minimum) from that
  // account. An account owing one is always available (accountStartAge).
  const needBeforeMinimum = remainingNeed;
  for (const acc of accountStates) {
    const minimum = minimumByAccount[acc.id] ?? 0;
    if (minimum <= 0) continue;
    const withdrawal = Math.min(minimum, acc.balance);
    acc.balance -= withdrawal;
    result.byAccount[acc.id] += withdrawal;
    result.traditionalWithdrawal += withdrawal;
    result.total += withdrawal;
    remainingNeed = Math.max(0, remainingNeed - withdrawal);
    recordWithdrawal(acc, withdrawal);  // NEW

    if (acc.balance <= 0 && accountDepletionAges[acc.id] === null) {
      accountDepletionAges[acc.id] = age;
    }
  }

  result.excessMinimum = Math.max(0, result.traditionalWithdrawal - needBeforeMinimum);

  // Step 2: Fill up to the low tax bracket with additional traditional withdrawals
  // (country-specific target balances tax efficiency against future tax torpedo risk)
  // The fill target is defined in TAX_DATA_YEAR dollars, so index it like
  // the brackets it fills.
  const filingStatus = profile.filingStatus || 'single';
  const baseFillTarget = countryConfig
    ? countryConfig.getLowBracketFillTarget(filingStatus, profile, age)
    : getUSLowBracketFillTarget(filingStatus);
  const targetOrdinaryIncome = baseFillTarget * taxIndex;
  const currentOrdinaryIncome = result.traditionalWithdrawal +
    (nonPortfolioTaxableIncome || 0);
  const roomInBracket = Math.max(0, targetOrdinaryIncome - currentOrdinaryIncome);

  // Withdraw additional from traditional if we have room and need the money
  const additionalTraditional = Math.min(roomInBracket, remainingNeed);
  let additionalRemaining = additionalTraditional;

  for (const acc of traditionalAccounts) {
    if (additionalRemaining <= 0) break;
    const withdrawal = Math.min(additionalRemaining, acc.balance);
    acc.balance -= withdrawal;
    result.byAccount[acc.id] += withdrawal;
    result.traditionalWithdrawal += withdrawal;
    result.total += withdrawal;
    additionalRemaining -= withdrawal;
    remainingNeed -= withdrawal;
    recordWithdrawal(acc, withdrawal);  // NEW

    if (acc.balance <= 0 && accountDepletionAges[acc.id] === null) {
      accountDepletionAges[acc.id] = age;
    }
  }

  // Step 3: Use Roth accounts for remaining needs (tax-free)
  for (const acc of rothAccounts) {
    if (remainingNeed <= 0) break;
    const withdrawal = Math.min(remainingNeed, acc.balance);
    acc.balance -= withdrawal;
    result.byAccount[acc.id] += withdrawal;
    result.rothWithdrawal += withdrawal;
    result.total += withdrawal;
    remainingNeed -= withdrawal;
    recordWithdrawal(acc, withdrawal);  // NEW

    if (acc.balance <= 0 && accountDepletionAges[acc.id] === null) {
      accountDepletionAges[acc.id] = age;
    }
  }

  // Step 4: Use taxable accounts if still need more
  for (const acc of taxableAccounts) {
    if (remainingNeed <= 0) break;
    const withdrawal = Math.min(remainingNeed, acc.balance);

    // Calculate gains portion (simplified: proportional to balance vs cost basis)
    const gains = withdrawal * taxableGainRatio(acc);

    acc.balance -= withdrawal;
    // Reduce cost basis proportionally
    if (acc.balance > 0) {
      acc.costBasis *= (acc.balance / (acc.balance + withdrawal));
    } else {
      acc.costBasis = 0;
    }

    result.byAccount[acc.id] += withdrawal;
    result.taxableWithdrawal += withdrawal;
    result.taxableGains += gains;
    result.total += withdrawal;
    remainingNeed -= withdrawal;
    recordWithdrawal(acc, withdrawal);  // NEW

    if (acc.balance <= 0 && accountDepletionAges[acc.id] === null) {
      accountDepletionAges[acc.id] = age;
    }
  }

  // Step 5: Use HSA as last resort (treat as tax-free for medical)
  for (const acc of hsaAccounts) {
    if (remainingNeed <= 0) break;
    const withdrawal = Math.min(remainingNeed, acc.balance);
    acc.balance -= withdrawal;
    result.byAccount[acc.id] += withdrawal;
    result.hsaWithdrawal += withdrawal;
    result.total += withdrawal;
    remainingNeed -= withdrawal;
    recordWithdrawal(acc, withdrawal);  // NEW

    if (acc.balance <= 0 && accountDepletionAges[acc.id] === null) {
      accountDepletionAges[acc.id] = age;
    }
  }

  // Step 6: If still need more money and have traditional accounts with balance,
  // withdraw beyond the 12% bracket (accepting higher taxes is better than not meeting needs)
  if (remainingNeed > 0) {
    for (const acc of traditionalAccounts) {
      if (remainingNeed <= 0) break;
      const withdrawal = Math.min(remainingNeed, acc.balance);
      acc.balance -= withdrawal;
      result.byAccount[acc.id] += withdrawal;
      result.traditionalWithdrawal += withdrawal;
      result.total += withdrawal;
      remainingNeed -= withdrawal;
      recordWithdrawal(acc, withdrawal);  // NEW

      if (acc.balance <= 0 && accountDepletionAges[acc.id] === null) {
        accountDepletionAges[acc.id] = age;
      }
    }
  }

  // Step 7: Last resort - draw accounts before their start age if we still
  // need money. Penalty-free ones go first (Roth, taxable, HSA, then
  // traditional accounts past the penalty age); accounts that would incur an
  // early-withdrawal penalty (US traditional before 59.5) go last.
  if (remainingNeed > 0) {
    // Get accounts that are NOT yet available
    const unavailableAccounts = accountStates.filter(state => {
      const account = accounts.find(a => a.id === state.id);
      if (!account) return false;

      const withdrawalAge = accountStartAge(account, profile.retirementAge, birthYear, countryConfig);
      return age < withdrawalAge && state.balance > 0;
    });

    const isPenalized = (type: string) => {
      if (!countryConfig) return false; // Penalties are only computed with a country
      const info = countryConfig.getPenaltyInfo(type);
      return info.appliesToAccountType && age < info.penaltyAge;
    };
    const treatmentOrder: Record<TaxTreatment, number> = { roth: 0, taxable: 1, hsa: 2, pretax: 3 };
    const rank = (acc: AccountState) =>
      (isPenalized(acc.type) ? 10 : 0) +
      (isTraditionalAccount(acc.type) ? 3 : treatmentOrder[getTaxTreatment(acc.type)]);
    const fallbackOrder = [...unavailableAccounts].sort((a, b) => rank(a) - rank(b));

    for (const acc of fallbackOrder) {
      if (remainingNeed <= 0) break;
      const withdrawal = Math.min(remainingNeed, acc.balance);
      // Gain ratio must be read from the pre-withdrawal balance, as in step 4
      const gainRatio = taxableGainRatio(acc);
      acc.balance -= withdrawal;
      result.byAccount[acc.id] += withdrawal;

      const treatment = getTaxTreatment(acc.type);
      if (isTraditionalAccount(acc.type)) {
        result.traditionalWithdrawal += withdrawal;
      } else if (treatment === 'roth') {
        result.rothWithdrawal += withdrawal;
      } else if (treatment === 'taxable') {
        result.taxableWithdrawal += withdrawal;
        result.taxableGains += withdrawal * gainRatio;
        if (acc.balance > 0) {
          acc.costBasis *= (acc.balance / (acc.balance + withdrawal));
        } else {
          acc.costBasis = 0;
        }
      } else if (treatment === 'hsa') {
        result.hsaWithdrawal += withdrawal;
      }

      result.total += withdrawal;
      remainingNeed -= withdrawal;
      recordWithdrawal(acc, withdrawal);

      if (acc.balance <= 0 && accountDepletionAges[acc.id] === null) {
        accountDepletionAges[acc.id] = age;
      }
    }
  }

  result.shortfall = Math.max(0, remainingNeed);
  return result;
}
