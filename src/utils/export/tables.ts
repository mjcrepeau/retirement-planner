import {
  Account,
  AccumulationResult,
  Assumptions,
  IncomeStream,
  Profile,
  RetirementResult,
  TaxTreatment,
  YearlyWithdrawal,
  getAccountTypeLabel,
  getIncomeTaxTreatmentLabel,
} from '../../types';
import type { CountryCode, CountryConfig } from '../../countries';
import { inflationFactor } from './realDollars';
import { RETURN_SCENARIO_LABELS, describeAdjustment } from '../returnScenarios';
import type { ExportColumn, ExportMeta, ExportRow, ExportTable } from './types';
import { retirementAccounts } from '../reinvestment';

export type AccumulationTableId = 'summary' | 'balances' | 'contributions';
export type WithdrawalTableId =
  | 'income'
  | 'withdrawals'
  | 'balances'
  | 'taxes'
  | 'incomeStreams';

export function currencyForCountry(country: CountryCode): string {
  return country === 'CA' ? 'CAD' : 'USD';
}

// ---------------------------------------------------------------------------
// Country wording, shared by the on-screen tables and the exports
// ---------------------------------------------------------------------------

/** The yearly minimum withdrawal from pre-tax accounts. */
export function minimumWithdrawalLabel(country: CountryCode): string {
  return country === 'CA' ? 'RRIF minimum' : 'RMD';
}

/**
 * The profile's government benefits (governmentBenefitIncome): CPP and OAS in
 * Canada. US Social Security is an income stream, so a US plan rarely has any.
 */
export function governmentBenefitsLabel(country: CountryCode): string {
  return country === 'CA' ? 'CPP/OAS' : 'Government benefits';
}

/** Income streams plus government benefits, as one column. */
export const INCOME_STREAMS_AND_BENEFITS_LABEL = 'Income streams & benefits';

const TREATMENT_ORDER: TaxTreatment[] = ['pretax', 'roth', 'taxable', 'hsa'];

const TREATMENT_WORDS: Record<CountryCode, Record<TaxTreatment, [string, string]>> = {
  // [name, how it is withdrawn]
  US: {
    pretax: ['Pre-tax', 'RMD required'],
    roth: ['Roth', 'tax-free'],
    taxable: ['Taxable', 'capital gains'],
    hsa: ['HSA', ''],
  },
  CA: {
    pretax: ['Registered', 'RRIF minimum'],
    roth: ['TFSA', 'tax-free'],
    taxable: ['Non-registered', 'capital gains'],
    hsa: ['HSA', ''],
  },
};

/**
 * Legend entries for tables coloured by tax treatment: one per treatment the
 * country's account types use (so no HSA in Canada), in the country's terms.
 * `withdrawal` adds how each is taxed or withdrawn.
 */
export function taxTreatmentLegend(
  config: Pick<CountryConfig, 'code' | 'accountTypes'>,
  withdrawal = false
): { treatment: TaxTreatment; label: string }[] {
  const used = new Set(config.accountTypes.map(type => type.taxTreatment));
  return TREATMENT_ORDER.filter(treatment => used.has(treatment)).map(treatment => {
    const [name, detail] = TREATMENT_WORDS[config.code][treatment];
    return { treatment, label: withdrawal && detail ? `${name} (${detail})` : name };
  });
}

/**
 * Says which return scenario a set of results shows, or null for returns as
 * entered. Every rate an export prints is already shifted, so the note says so.
 */
export function returnScenarioNote(assumptions: Assumptions): string | null {
  const applied = assumptions.appliedReturnScenario;
  if (!applied) return null;
  return `${RETURN_SCENARIO_LABELS[applied.scenario]}: ${describeAdjustment(
    applied.adjustment
  ).toLowerCase()} than entered (already included in the rates shown)`;
}

export function buildExportMeta(
  profile: Profile,
  assumptions: Assumptions,
  country: CountryCode,
  now: Date = new Date()
): ExportMeta {
  return {
    generatedAt: now,
    country,
    currency: currencyForCountry(country),
    baseYear: now.getFullYear(),
    profile,
    assumptions,
  };
}

/** Column keys are derived from account/stream ids, which are UUIDs. */
function accountColumns(accounts: Account[], suffix = ''): ExportColumn[] {
  return accounts.map(account => ({
    key: account.id,
    label: `${account.name}${suffix}`,
    type: 'currency' as const,
  }));
}

/** Export headers are title case ("RRIF Minimum"); the screen uses sentence case. */
function titleCase(label: string): string {
  return label.replace(/(^|\s)([a-z])/g, (_, space: string, letter: string) => space + letter.toUpperCase());
}

const AGE_COLUMNS: ExportColumn[] = [
  { key: 'age', label: 'Age', type: 'number' },
  { key: 'year', label: 'Year', type: 'number' },
];

const FACTOR_COLUMN: ExportColumn = {
  key: 'inflationFactor',
  label: 'Inflation Factor',
  type: 'factor',
};

// ---------------------------------------------------------------------------
// Accumulation phase
// ---------------------------------------------------------------------------

export interface AccumulationYearFlow {
  /** Your and employer contributions for the year starting at this age. */
  contributions: number;
  /**
   * Investment growth over the same year, or null on the last (retirement-age)
   * row, which has no next balance. Balance + contributions + growth is the
   * next row's balance.
   */
  growth: number | null;
}

/**
 * What changes a row's balance into the next row's: the year's contributions
 * (which land in the next balance; see YearlyAccountBalance) and the rest,
 * investment growth. Shared by the on-screen table and the CSV.
 */
export function accumulationYearFlows(
  accounts: Account[],
  result: AccumulationResult
): AccumulationYearFlow[] {
  const years = result.yearlyBalances;
  return years.map((yearData, index) => {
    const contributions = accounts.reduce(
      (sum, account) =>
        sum +
        (yearData.contributions[account.id] || 0) +
        (yearData.employerContributions[account.id] || 0),
      0
    );
    const next = years[index + 1];
    return {
      contributions,
      growth: next ? next.totalBalance - yearData.totalBalance - contributions : null,
    };
  });
}

export function buildAccumulationTable(
  tableId: AccumulationTableId,
  accounts: Account[],
  result: AccumulationResult,
  meta: ExportMeta
): ExportTable {
  const { inflationRate } = meta.assumptions;
  const currentAge = meta.profile.currentAge;
  const factorFor = (age: number) => inflationFactor(age - currentAge, inflationRate);

  if (tableId === 'summary') {
    const flows = accumulationYearFlows(accounts, result);
    const rows: ExportRow[] = result.yearlyBalances.map((yearData, index) => {
      const { contributions: totalContributions, growth } = flows[index];
      const factor = factorFor(yearData.age);

      return {
        age: yearData.age,
        year: yearData.year,
        totalBalance: yearData.totalBalance,
        totalBalanceReal: yearData.totalBalance / factor,
        totalContributions,
        totalContributionsReal: totalContributions / factor,
        growth,
        inflationFactor: factor,
      };
    });

    return {
      id: 'accumulation-summary',
      title: 'Accumulation — Summary',
      columns: [
        ...AGE_COLUMNS,
        { key: 'totalBalance', label: 'Total Balance', type: 'currency' },
        { key: 'totalBalanceReal', label: 'Total Balance (Real)', type: 'currency' },
        { key: 'totalContributions', label: 'Total Contributions', type: 'currency' },
        {
          key: 'totalContributionsReal',
          label: 'Total Contributions (Real)',
          type: 'currency',
        },
        { key: 'growth', label: 'Investment Growth', type: 'currency' },
        FACTOR_COLUMN,
      ],
      rows,
      meta,
    };
  }

  if (tableId === 'balances') {
    const rows: ExportRow[] = result.yearlyBalances.map(yearData => {
      const row: ExportRow = {
        age: yearData.age,
        year: yearData.year,
        total: yearData.totalBalance,
        inflationFactor: factorFor(yearData.age),
      };
      accounts.forEach(account => {
        row[account.id] = yearData.balances[account.id] || 0;
      });
      return row;
    });

    return {
      id: 'accumulation-balances',
      title: 'Accumulation — Balances by Account',
      columns: [
        ...AGE_COLUMNS,
        ...accountColumns(accounts),
        { key: 'total', label: 'Total', type: 'currency' },
        FACTOR_COLUMN,
      ],
      rows,
      meta,
    };
  }

  // Contributions: employer money gets its own column so the CSV stays numeric.
  const hasEmployer = (account: Account) =>
    result.yearlyBalances.some(yearData => (yearData.employerContributions[account.id] || 0) > 0);

  const columns: ExportColumn[] = [
    ...AGE_COLUMNS,
    ...accounts.flatMap<ExportColumn>(account => {
      const own: ExportColumn = {
        key: account.id,
        label: account.name,
        type: 'currency',
      };
      return hasEmployer(account)
        ? [
            own,
            {
              key: `${account.id}:employer`,
              label: `${account.name} (Employer)`,
              type: 'currency',
            },
          ]
        : [own];
    }),
    { key: 'total', label: 'Total', type: 'currency' },
    FACTOR_COLUMN,
  ];

  const rows: ExportRow[] = result.yearlyBalances.map(yearData => {
    const row: ExportRow = {
      age: yearData.age,
      year: yearData.year,
      inflationFactor: factorFor(yearData.age),
    };
    let total = 0;
    accounts.forEach(account => {
      const contribution = yearData.contributions[account.id] || 0;
      const employer = yearData.employerContributions[account.id] || 0;
      row[account.id] = contribution;
      if (hasEmployer(account)) {
        row[`${account.id}:employer`] = employer;
      }
      total += contribution + employer;
    });
    row.total = total;
    return row;
  });

  const footer: ExportRow = { age: 'Lifetime Total', year: null, inflationFactor: null };
  let lifetimeTotal = 0;
  accounts.forEach(account => {
    const contributions = result.yearlyBalances.reduce(
      (sum, yearData) => sum + (yearData.contributions[account.id] || 0),
      0
    );
    const employer = result.yearlyBalances.reduce(
      (sum, yearData) => sum + (yearData.employerContributions[account.id] || 0),
      0
    );
    footer[account.id] = contributions;
    if (hasEmployer(account)) {
      footer[`${account.id}:employer`] = employer;
    }
    lifetimeTotal += contributions + employer;
  });
  footer.total = lifetimeTotal;

  return {
    id: 'accumulation-contributions',
    title: 'Accumulation — Contributions',
    columns,
    rows,
    footer,
    meta,
  };
}

// ---------------------------------------------------------------------------
// Retirement phase
// ---------------------------------------------------------------------------

/** A stream's nominal income in a year, or null when it isn't paying. */
function streamIncome(stream: IncomeStream, yearData: YearlyWithdrawal): number | null {
  // Own keys only: an id such as "toString" is "in" every object.
  return Object.hasOwn(yearData.incomeByStream, stream.id) ? yearData.incomeByStream[stream.id] : null;
}

export function buildWithdrawalTable(
  tableId: WithdrawalTableId,
  planAccounts: Account[],
  result: RetirementResult,
  incomeStreams: IncomeStream[],
  meta: ExportMeta
): ExportTable {
  const { inflationRate } = meta.assumptions;
  const currentAge = meta.profile.currentAge;
  const factorFor = (age: number) => inflationFactor(age - currentAge, inflationRate);
  const regionalTaxLabel = meta.country === 'CA' ? 'Provincial Tax' : 'State Tax';
  const years = result.yearlyWithdrawals;
  const accounts = retirementAccounts(planAccounts, result);
  const hasReinvested = years.some(y => y.reinvestedAmount > 0);
  // An amount is after tax; a withdrawal-rate target is before tax.
  const spendingLabel =
    meta.assumptions.spendingMode === 'amount' ? 'Spending (After Tax)' : 'Target Spending';

  if (tableId === 'income') {
    const rows: ExportRow[] = years.map(yearData => {
      const factor = factorFor(yearData.age);
      return {
        age: yearData.age,
        year: yearData.year,
        targetSpending: yearData.targetSpending,
        targetSpendingReal: yearData.targetSpending / factor,
        totalWithdrawal: yearData.totalWithdrawal,
        retirementIncome: yearData.governmentBenefitIncome + yearData.incomeStreamIncome,
        grossIncome: yearData.grossIncome,
        totalTax: yearData.totalTax,
        afterTaxIncome: yearData.afterTaxIncome,
        afterTaxIncomeReal: yearData.afterTaxIncome / factor,
        ...(hasReinvested ? { reinvested: yearData.reinvestedAmount } : {}),
        shortfall: yearData.spendingShortfall,
        inflationFactor: factor,
      };
    });

    const footer: ExportRow = {
      age: 'Lifetime Total',
      year: null,
      targetSpending: null,
      targetSpendingReal: null,
      totalWithdrawal: years.reduce((sum, y) => sum + y.totalWithdrawal, 0),
      retirementIncome: years.reduce(
        (sum, y) => sum + y.governmentBenefitIncome + y.incomeStreamIncome,
        0
      ),
      grossIncome: years.reduce((sum, y) => sum + y.grossIncome, 0),
      totalTax: result.lifetimeTaxesPaid,
      afterTaxIncome: years.reduce((sum, y) => sum + y.afterTaxIncome, 0),
      afterTaxIncomeReal: years.reduce(
        (sum, y) => sum + y.afterTaxIncome / factorFor(y.age),
        0
      ),
      ...(hasReinvested ? { reinvested: years.reduce((sum, y) => sum + y.reinvestedAmount, 0) } : {}),
      shortfall: years.reduce((sum, y) => sum + y.spendingShortfall, 0),
      inflationFactor: null,
    };

    return {
      id: 'retirement-income',
      title: 'Retirement — Income & Spending',
      columns: [
        ...AGE_COLUMNS,
        { key: 'targetSpending', label: spendingLabel, type: 'currency' },
        { key: 'targetSpendingReal', label: `${spendingLabel} (Real)`, type: 'currency' },
        { key: 'totalWithdrawal', label: 'Withdrawals', type: 'currency' },
        { key: 'retirementIncome', label: titleCase(INCOME_STREAMS_AND_BENEFITS_LABEL), type: 'currency' },
        { key: 'grossIncome', label: 'Gross Income', type: 'currency' },
        { key: 'totalTax', label: 'Total Taxes', type: 'currency' },
        { key: 'afterTaxIncome', label: 'After-Tax Income', type: 'currency' },
        { key: 'afterTaxIncomeReal', label: 'After-Tax Income (Real)', type: 'currency' },
        ...(hasReinvested
          ? [{ key: 'reinvested', label: 'Reinvested (of After-Tax Income)', type: 'currency' as const }]
          : []),
        { key: 'shortfall', label: 'Spending Shortfall', type: 'currency' },
        FACTOR_COLUMN,
      ],
      rows,
      footer,
      meta,
    };
  }

  if (tableId === 'withdrawals') {
    const rows: ExportRow[] = years.map(yearData => {
      const row: ExportRow = {
        age: yearData.age,
        year: yearData.year,
        rmd: yearData.rmdAmount,
        total: yearData.totalWithdrawal,
        penalties: yearData.totalPenalties,
        inflationFactor: factorFor(yearData.age),
      };
      accounts.forEach(account => {
        row[account.id] = yearData.withdrawals[account.id] || 0;
      });
      return row;
    });

    return {
      id: 'retirement-withdrawals',
      title: 'Retirement — Withdrawals by Account',
      columns: [
        ...AGE_COLUMNS,
        { key: 'rmd', label: titleCase(minimumWithdrawalLabel(meta.country)), type: 'currency' },
        ...accountColumns(accounts),
        { key: 'total', label: 'Total', type: 'currency' },
        { key: 'penalties', label: 'Early Withdrawal Penalties', type: 'currency' },
        FACTOR_COLUMN,
      ],
      rows,
      meta,
    };
  }

  if (tableId === 'balances') {
    const rows: ExportRow[] = years.map(yearData => {
      const factor = factorFor(yearData.age);
      const row: ExportRow = {
        age: yearData.age,
        year: yearData.year,
        total: yearData.totalRemainingBalance,
        totalReal: yearData.totalRemainingBalance / factor,
        inflationFactor: factor,
      };
      accounts.forEach(account => {
        row[account.id] = yearData.remainingBalances[account.id] || 0;
      });
      return row;
    });

    return {
      id: 'retirement-balances',
      title: 'Retirement — Remaining Balances',
      columns: [
        ...AGE_COLUMNS,
        ...accountColumns(accounts),
        { key: 'total', label: 'Total', type: 'currency' },
        { key: 'totalReal', label: 'Total (Real)', type: 'currency' },
        FACTOR_COLUMN,
      ],
      rows,
      meta,
    };
  }

  if (tableId === 'taxes') {
    const rows: ExportRow[] = years.map(yearData => {
      const factor = factorFor(yearData.age);
      return {
        age: yearData.age,
        year: yearData.year,
        grossIncome: yearData.grossIncome,
        federalTax: yearData.federalTax,
        stateTax: yearData.stateTax,
        penalties: yearData.totalPenalties,
        totalTax: yearData.totalTax,
        totalTaxReal: yearData.totalTax / factor,
        effectiveRate:
          yearData.grossIncome > 0 ? yearData.totalTax / yearData.grossIncome : 0,
        inflationFactor: factor,
      };
    });

    const lifetimeGross = years.reduce((sum, y) => sum + y.grossIncome, 0);
    const footer: ExportRow = {
      age: 'Lifetime Total',
      year: null,
      grossIncome: lifetimeGross,
      federalTax: years.reduce((sum, y) => sum + y.federalTax, 0),
      stateTax: years.reduce((sum, y) => sum + y.stateTax, 0),
      penalties: years.reduce((sum, y) => sum + y.totalPenalties, 0),
      totalTax: result.lifetimeTaxesPaid,
      totalTaxReal: years.reduce((sum, y) => sum + y.totalTax / factorFor(y.age), 0),
      effectiveRate: lifetimeGross > 0 ? result.lifetimeTaxesPaid / lifetimeGross : 0,
      inflationFactor: null,
    };

    return {
      id: 'retirement-taxes',
      title: 'Retirement — Tax Details',
      columns: [
        ...AGE_COLUMNS,
        { key: 'grossIncome', label: 'Gross Income', type: 'currency' },
        { key: 'federalTax', label: 'Federal Tax', type: 'currency' },
        { key: 'stateTax', label: regionalTaxLabel, type: 'currency' },
        { key: 'penalties', label: 'Penalties', type: 'currency' },
        { key: 'totalTax', label: 'Total Tax', type: 'currency' },
        { key: 'totalTaxReal', label: 'Total Tax (Real)', type: 'currency' },
        { key: 'effectiveRate', label: 'Effective Rate', type: 'percent' },
        FACTOR_COLUMN,
      ],
      rows,
      footer,
      meta,
    };
  }

  // Income streams
  const hasGovernmentBenefits = years.some(y => y.governmentBenefitIncome > 0);

  const columns: ExportColumn[] = [
    ...AGE_COLUMNS,
    ...incomeStreams.map<ExportColumn>(stream => ({
      key: stream.id,
      label: stream.name,
      type: 'currency',
    })),
    ...(hasGovernmentBenefits
      ? [
          {
            key: 'governmentBenefits',
            label: titleCase(governmentBenefitsLabel(meta.country)),
            type: 'currency' as const,
          },
        ]
      : []),
    { key: 'total', label: 'Total', type: 'currency' },
    FACTOR_COLUMN,
  ];

  const rows: ExportRow[] = years.map(yearData => {
    const row: ExportRow = {
      age: yearData.age,
      year: yearData.year,
      total: yearData.governmentBenefitIncome + yearData.incomeStreamIncome,
      inflationFactor: factorFor(yearData.age),
    };
    incomeStreams.forEach(stream => {
      row[stream.id] = streamIncome(stream, yearData);
    });
    if (hasGovernmentBenefits) {
      row.governmentBenefits = yearData.governmentBenefitIncome;
    }
    return row;
  });

  const footer: ExportRow = { age: 'Lifetime Total', year: null, inflationFactor: null };
  incomeStreams.forEach(stream => {
    footer[stream.id] = years.reduce(
      (sum, yearData) => sum + (streamIncome(stream, yearData) ?? 0),
      0
    );
  });
  if (hasGovernmentBenefits) {
    footer.governmentBenefits = years.reduce(
      (sum, y) => sum + y.governmentBenefitIncome,
      0
    );
  }
  footer.total = years.reduce(
    (sum, y) => sum + y.governmentBenefitIncome + y.incomeStreamIncome,
    0
  );

  return {
    id: 'retirement-income-streams',
    title: 'Retirement — Income Streams',
    columns,
    rows,
    footer,
    meta,
  };
}

// ---------------------------------------------------------------------------
// Plan inputs (print report only)
// ---------------------------------------------------------------------------

/**
 * Plan inputs for the print report. Contribution figures are this year's, as
 * the projection computes them (so percent-of-pay contributions and
 * salary-based employer contributions show in dollars too).
 */
export function buildAccountsTable(
  accounts: Account[],
  meta: ExportMeta,
  accumulation?: AccumulationResult
): ExportTable {
  const firstYear = accumulation?.yearlyBalances[0];
  const rows: ExportRow[] = accounts.map(account => {
    // The pre-tax balance generated for a Roth 401(k)'s employer money is not
    // an account the user entered; say so rather than list it like one.
    const parent = account.employerFundsFor
      ? accounts.find(other => other.id === account.employerFundsFor)
      : undefined;
    const typeLabel = account.employerFundsFor
      ? `Generated: ${parent ? `${parent.name}’s` : 'Roth 401(k)'} employer money, pre-tax`
      : getAccountTypeLabel(account.type);
    const percentOfPay =
      account.contributionMode === 'salaryPercent' &&
      ((firstYear?.salary ?? 0) > 0 || (account.salary ?? 0) > 0);
    return {
      name: account.name,
      type: `${typeLabel}${account.spouse ? ', spouse’s' : ''}`,
      ownSalary: account.salary && account.salary > 0 ? account.salary : null,
      contributionEndAge: account.contributionEndAge ?? null,
      balance: account.balance,
      annualContribution: firstYear
        ? firstYear.contributions[account.id] ?? 0
        : account.annualContribution,
      contributionPercent: percentOfPay ? account.contributionPercent ?? 0 : null,
      employerContribution: firstYear?.employerContributions[account.id] || null,
      contributionGrowthRate: percentOfPay ? null : account.contributionGrowthRate,
      returnRate: account.returnRate,
      withdrawalStartAge: account.withdrawalRules?.startAge ?? null,
    };
  });

  return {
    id: 'accounts',
    title: 'Investment Accounts',
    columns: [
      { key: 'name', label: 'Account', type: 'text' },
      { key: 'type', label: 'Type', type: 'text' },
      { key: 'balance', label: 'Current Balance', type: 'currency' },
      { key: 'annualContribution', label: 'Contribution This Year', type: 'currency' },
      { key: 'contributionPercent', label: 'Contribution (% of Pay)', type: 'percent' },
      { key: 'employerContribution', label: 'Employer This Year', type: 'currency' },
      // Only when an account sets them, to keep the usual table narrow.
      ...(accounts.some(account => (account.salary ?? 0) > 0)
        ? [{ key: 'ownSalary', label: 'Own Salary', type: 'currency' as const }]
        : []),
      { key: 'contributionGrowthRate', label: 'Contribution Growth', type: 'percent' },
      ...(accounts.some(account => account.contributionEndAge !== undefined)
        ? [{ key: 'contributionEndAge', label: 'Contributions End At Age', type: 'number' as const }]
        : []),
      { key: 'returnRate', label: 'Return Rate', type: 'percent' },
      { key: 'withdrawalStartAge', label: 'Withdrawals From Age', type: 'number' },
    ],
    rows,
    meta,
  };
}

export function buildIncomeStreamsTable(
  incomeStreams: IncomeStream[],
  meta: ExportMeta
): ExportTable {
  const rows: ExportRow[] = incomeStreams.map(stream => ({
    name: stream.name,
    monthlyAmount: stream.monthlyAmount,
    annualAmount: stream.monthlyAmount * 12,
    startAge: stream.startAge,
    endAge: stream.endAge ?? null,
    taxTreatment: getIncomeTaxTreatmentLabel(stream.taxTreatment),
    inflationAdjusted: stream.inflationAdjusted === false ? 'No (fixed payment)' : 'Yes',
  }));

  return {
    id: 'income-streams',
    title: 'Income Streams (today’s dollars; fixed payments as paid)',
    columns: [
      { key: 'name', label: 'Stream', type: 'text' },
      { key: 'monthlyAmount', label: 'Monthly', type: 'currency' },
      { key: 'annualAmount', label: 'Annual', type: 'currency' },
      { key: 'startAge', label: 'Start Age', type: 'number' },
      { key: 'endAge', label: 'End Age', type: 'number' },
      { key: 'taxTreatment', label: 'Tax Treatment', type: 'text' },
      { key: 'inflationAdjusted', label: 'Rises With Inflation', type: 'text' },
    ],
    rows,
    meta,
  };
}
