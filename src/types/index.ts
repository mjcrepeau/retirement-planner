// Country code
export type CountryCode = 'US' | 'CA';

// US Account Types
export type USAccountType =
  | 'traditional_401k'
  | 'roth_401k'
  | 'traditional_ira'
  | 'roth_ira'
  | 'taxable'
  | 'hsa';

// Canadian Account Types
export type CAAccountType =
  | 'rrsp'
  | 'tfsa'
  | 'rrif'
  | 'lira'
  | 'lif'
  | 'fhsa'
  | 'non_registered'
  | 'employer_rrsp';

// Combined account type (union of all countries)
export type AccountType = USAccountType | CAAccountType;

/**
 * Runtime list of every account type, for validating data that arrives from
 * outside the app (imported scenario files). The `AssertAllAccountTypes` alias
 * below fails to compile if a member of the union is missing here.
 */
export const ALL_ACCOUNT_TYPES = [
  'traditional_401k',
  'roth_401k',
  'traditional_ira',
  'roth_ira',
  'taxable',
  'hsa',
  'rrsp',
  'tfsa',
  'rrif',
  'lira',
  'lif',
  'fhsa',
  'non_registered',
  'employer_rrsp',
] as const satisfies readonly AccountType[];

type AssertNever<T extends never> = T;
export type AssertAllAccountTypes = AssertNever<
  Exclude<AccountType, (typeof ALL_ACCOUNT_TYPES)[number]>
>;

export function isAccountType(value: unknown): value is AccountType {
  return typeof value === 'string' && (ALL_ACCOUNT_TYPES as readonly string[]).includes(value);
}

export type FilingStatus = 'single' | 'married_filing_jointly';

export type TaxTreatment = 'pretax' | 'roth' | 'taxable' | 'hsa';

export type IncomeTaxTreatment = 'social_security' | 'fully_taxable' | 'other_income' | 'tax_free';

export const ALL_INCOME_TAX_TREATMENTS = [
  'social_security',
  'fully_taxable',
  'other_income',
  'tax_free',
] as const satisfies readonly IncomeTaxTreatment[];

export type AssertAllIncomeTaxTreatments = AssertNever<
  Exclude<IncomeTaxTreatment, (typeof ALL_INCOME_TAX_TREATMENTS)[number]>
>;

export function isIncomeTaxTreatment(value: unknown): value is IncomeTaxTreatment {
  return (
    typeof value === 'string' &&
    (ALL_INCOME_TAX_TREATMENTS as readonly string[]).includes(value)
  );
}

export interface IncomeStream {
  id: string;
  name: string;
  // In today's dollars when the stream rises with inflation; otherwise the
  // fixed payment it will pay, which never changes.
  monthlyAmount: number;
  startAge: number;
  endAge?: number;            // optional: last age income is received
  taxTreatment: IncomeTaxTreatment;
  // Defaults to true. False for pensions and annuities with no cost-of-living
  // adjustment: the payment stays at monthlyAmount in nominal dollars.
  inflationAdjusted?: boolean;
}

export interface AccountWithdrawalRules {
  startAge: number;  // Age when withdrawals can begin
}

export interface EarlyWithdrawalPenalty {
  amount: number;      // Penalty amount in dollars
  accountId: string;   // Which account triggered it
  accountName: string; // For display purposes
}

/**
 * One step of an employer's matching formula: the employer adds `rate` of
 * what you contribute, on your contributions up to `upToPercent` of salary.
 * Tiers stack in order, each covering the slice above the previous tier's
 * `upToPercent` ("100% of the first 3%, then 50% of the next 2%" is
 * [{rate: 1, upToPercent: 0.03}, {rate: 0.5, upToPercent: 0.05}]).
 */
export interface MatchTier {
  rate: number;        // as decimal, 1 = 100%
  upToPercent: number; // of salary, as decimal; cumulative upper bound
}

/** Salary-based employer contributions. Requires `Profile.salary`. */
export interface EmployerContribution {
  // Paid whether or not you contribute (a non-elective or "safe harbor"
  // contribution), as a decimal share of salary.
  flatPercent: number;
  matchTiers: MatchTier[];
  // Optional ceiling on the match portion, in dollars per year. Not indexed.
  annualMatchCap?: number;
}

export type ContributionMode = 'amount' | 'salaryPercent';

export type HsaCoverage = 'self' | 'family';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  balance: number;
  annualContribution: number;
  contributionGrowthRate: number; // as decimal, e.g., 0.03
  returnRate: number; // as decimal
  // 'salaryPercent' sets your contribution as a share of salary
  // (contributionPercent), so it rises with raises and ignores
  // annualContribution/contributionGrowthRate. Needs Profile.salary.
  contributionMode?: ContributionMode;
  contributionPercent?: number; // as decimal of salary
  // Salary-based employer contributions (401k and employer RRSP). When set,
  // it replaces the older employerMatchPercent/employerMatchLimit pair.
  employer?: EmployerContribution;
  // Older contribution-based match, still used when `employer` is unset
  // (e.g. no salary entered): the employer adds employerMatchPercent of your
  // contribution, up to employerMatchLimit dollars a year.
  employerMatchPercent?: number; // as decimal
  employerMatchLimit?: number; // dollar amount
  hsaCoverage?: HsaCoverage; // HSA only: which annual limit applies
  // Workplace accounts only: the pay this account's percent-of-pay
  // contribution and employer formula use, and its yearly raise, in place of
  // Profile.salary / Profile.salaryGrowthRate (a spouse's 401(k), a second job).
  salary?: number;
  salaryGrowthRate?: number; // as decimal
  // Your and the employer's contributions stop from this age (the plan's
  // age), e.g. a spouse who retires first. Ignored at or past retirement age.
  contributionEndAge?: number;
  // The account is a spouse's. Only groups the contribution-limit checks,
  // which are per person; everything else treats the plan as one household.
  spouse?: boolean;
  // Roth 401(k) only: true when the plan pays employer contributions as Roth.
  // By default they go into a separate pre-tax balance, as in most plans.
  employerContributionsRoth?: boolean;
  // Set only on the generated pre-tax balance that holds a Roth 401(k)'s
  // employer money (see withEmployerSubAccounts): the parent account's id.
  // Never stored.
  employerFundsFor?: string;
  withdrawalRules?: AccountWithdrawalRules;  // Optional for backwards compatibility
  // Taxable accounts only: amount originally invested (for capital gains).
  // Defaults to the full current balance when unset. Contributions made
  // during the accumulation phase are added to it automatically.
  costBasis?: number;
}

export interface Profile {
  country: CountryCode;
  currentAge: number;
  retirementAge: number;
  lifeExpectancy: number;
  region: string; // State code (US) or Province code (CA)
  filingStatus?: FilingStatus; // US only
  stateTaxRate?: number; // US only (as decimal), CA uses province
  socialSecurityBenefit?: number; // Canada CPP only; US uses income streams (annual)
  socialSecurityStartAge?: number; // Canada CPP start age; US uses income streams
  secondaryBenefitStartAge?: number; // OAS for CA
  secondaryBenefitAmount?: number; // OAS amount for CA
  // This year's gross salary in today's dollars, and its yearly raise.
  // Drives salary-based employer contributions and percent-of-pay
  // contributions; ignored when unset or 0.
  salary?: number;
  salaryGrowthRate?: number; // as decimal
  // Canada only: tax the household as two people with equal incomes (tax on
  // half the income, doubled) instead of one. An even-split assumption, not
  // a model of two people.
  incomeSplitting?: boolean;
}

/**
 * How retirement spending is set. 'withdrawalRate' (the default) spends the
 * safe withdrawal rate times the portfolio at retirement, before tax.
 * 'amount' spends `annualSpending` (today's dollars, after tax), changing at
 * the ages in `spendingSteps`; withdrawals are grossed up to cover the tax.
 */
export type SpendingMode = 'withdrawalRate' | 'amount';

/** From `fromAge` on, spending is `annualSpending` (today's dollars, after tax). */
export interface SpendingStep {
  fromAge: number;
  annualSpending: number;
}

export interface Assumptions {
  inflationRate: number; // as decimal
  safeWithdrawalRate: number; // as decimal
  retirementReturnRate: number; // as decimal
  spendingMode?: SpendingMode;
  annualSpending?: number; // today's dollars, after tax; 'amount' mode only
  spendingSteps?: SpendingStep[]; // 'amount' mode only
  // How many points lower (conservative) and higher (optimistic) every
  // return is in the return scenarios, as positive decimals. Default 0.02.
  conservativeReturnSpread?: number;
  optimisticReturnSpread?: number;
  // Risk modeling: how much returns vary from year to year (default medium),
  // and the yearly spending it tests (today's dollars, after tax) when
  // spending is a % of the portfolio; unset means what the plan spends.
  marketSwings?: MarketSwings;
  riskSpending?: number;
  // Set only on the adjusted copy the results are computed from (see
  // applyReturnScenario), so exports can say which scenario they show.
  // Never stored.
  appliedReturnScenario?: AppliedReturnScenario;
}

export type MarketSwings = 'low' | 'medium' | 'high';

export type ReturnScenario = 'conservative' | 'expected' | 'optimistic';

export interface AppliedReturnScenario {
  scenario: ReturnScenario;
  /** Change applied to every return, as a decimal (−0.02 = 2 points lower). */
  adjustment: number;
}

export interface YearlyAccountBalance {
  age: number;
  year: number;
  balances: Record<string, number>; // accountId -> balance
  totalBalance: number;
  // accountId -> your contribution made during the year starting at this age
  // (it lands in the next row's balance); 0 in the retirement-age row.
  contributions: Record<string, number>;
  // accountId -> the employer's contribution for the same year (flat plus
  // match); 0 for accounts without one and in the retirement-age row.
  employerContributions: Record<string, number>;
  // Projected salary for the year starting at this age (0 when no salary is
  // entered or in the retirement-age row).
  salary: number;
}

export interface AccumulationResult {
  yearlyBalances: YearlyAccountBalance[];
  finalBalances: Record<string, number>;
  totalAtRetirement: number;
  breakdownByGroup: Record<string, number>; // Flexible groupings defined by country
  // Cost basis at retirement for taxable accounts: starting basis plus all
  // contributions made during accumulation. Optional so mock results without
  // an accumulation phase still work; the engine falls back to the account's
  // own costBasis (or full balance) when absent.
  finalCostBasis?: Record<string, number>;
}

export interface YearlyWithdrawal {
  age: number;
  year: number;
  withdrawals: Record<string, number>; // accountId -> withdrawal
  remainingBalances: Record<string, number>; // accountId -> remaining balance
  totalWithdrawal: number;
  governmentBenefitIncome: number;  // was socialSecurityIncome — Canada CPP/OAS only
  incomeStreamIncome: number;       // user-defined income streams (SS, pensions, etc.)
  incomeByStream: Record<string, number>; // streamId -> nominal income this year
  grossIncome: number;
  federalTax: number;
  stateTax: number;
  totalTax: number;
  afterTaxIncome: number;
  targetSpending: number;
  rmdAmount: number;
  // Part of the minimum withdrawal beyond the year's spending, put into a
  // taxable account (net of the tax it caused, in the withdrawal-rate mode).
  // It is included in grossIncome and afterTaxIncome.
  reinvestedAmount: number;
  totalRemainingBalance: number;
  earlyWithdrawalPenalties: EarlyWithdrawalPenalty[];
  totalPenalties: number;
  // Portion of target spending the portfolio + income could not cover this
  // year (0 when the target was fully met).
  spendingShortfall: number;
}

export interface RetirementResult {
  yearlyWithdrawals: YearlyWithdrawal[];
  portfolioDepletionAge: number | null; // null if never depletes
  lifetimeTaxesPaid: number;
  sustainableMonthlyWithdrawal: number;
  sustainableAnnualWithdrawal: number;
  accountDepletionAges: Record<string, number | null>; // accountId -> age when depleted
  // The taxable account the engine opened for reinvested minimum withdrawals,
  // when the plan has none of its own and needed one (see reinvestment.ts).
  reinvestmentAccount?: Account;
}

export interface AppState {
  accounts: Account[];
  profile: Profile;
  assumptions: Assumptions;
}

// Tax bracket structure
export interface TaxBracket {
  min: number;
  max: number;
  rate: number;
}

// RMD table entry
export interface RMDEntry {
  age: number;
  divisor: number;
}

// Helper function type for getting tax treatment
export function getTaxTreatment(accountType: AccountType): TaxTreatment {
  switch (accountType) {
    // US accounts
    case 'traditional_401k':
    case 'traditional_ira':
      return 'pretax';
    case 'roth_401k':
    case 'roth_ira':
      return 'roth';
    case 'taxable':
      return 'taxable';
    case 'hsa':
      return 'hsa';
    // Canadian accounts
    case 'rrsp':
    case 'rrif':
    case 'lira':
    case 'lif':
    case 'fhsa':
    case 'employer_rrsp':
      return 'pretax';
    case 'tfsa':
      return 'roth';
    case 'non_registered':
      return 'taxable';
    default:
      return 'taxable';
  }
}

export function getAccountTypeLabel(type: AccountType): string {
  switch (type) {
    // US accounts
    case 'traditional_401k':
      return 'Traditional 401(k)';
    case 'roth_401k':
      return 'Roth 401(k)';
    case 'traditional_ira':
      return 'Traditional IRA';
    case 'roth_ira':
      return 'Roth IRA';
    case 'taxable':
      return 'Taxable Brokerage';
    case 'hsa':
      return 'HSA';
    // Canadian accounts
    case 'rrsp':
      return 'RRSP';
    case 'tfsa':
      return 'TFSA';
    case 'rrif':
      return 'RRIF';
    case 'lira':
      return 'LIRA';
    case 'lif':
      return 'LIF';
    case 'fhsa':
      return 'FHSA';
    case 'non_registered':
      return 'Non-Registered';
    case 'employer_rrsp':
      return 'Employer RRSP';
    default:
      return type;
  }
}

export function is401k(type: AccountType): boolean {
  return type === 'traditional_401k' || type === 'roth_401k';
}

export function isTraditional(type: string): boolean {
  return type === 'traditional_401k' || type === 'traditional_ira';
}

export function getIncomeTaxTreatmentLabel(treatment: IncomeTaxTreatment): string {
  switch (treatment) {
    case 'social_security':
      return 'Social Security';
    case 'fully_taxable':
      return 'Pension / Annuity';
    case 'other_income':
      return 'Other Income';
    case 'tax_free':
      return 'Tax-Free';
  }
}
