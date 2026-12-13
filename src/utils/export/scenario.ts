import {
  Account,
  AccountType,
  Assumptions,
  EmployerContribution,
  FilingStatus,
  IncomeStream,
  Profile,
  isAccountType,
  isIncomeTaxTreatment,
} from '../../types';
import type { CountryCode } from '../../countries';

export const SCENARIO_APP_ID = 'retirement-planner';
// v2 added salary, percent-of-pay contributions, salary-based employer
// contributions, HSA coverage and fixed (non-indexed) income streams. v3 added
// the spending mode, amount and age steps, and the return scenario spreads.
// v4 added Roth employer contributions on Roth 401(k)s.
// v5 added per-account salary, contribution end age and spouse flag, and
// Canada's income splitting. Older files still load: every field added
// since v1 is optional.
export const SCENARIO_SCHEMA_VERSION = 5;

export interface ScenarioFile {
  app: typeof SCENARIO_APP_ID;
  schemaVersion: number;
  exportedAt: string;
  country: CountryCode;
  profile: Profile;
  accounts: Account[];
  incomeStreams: IncomeStream[];
  assumptions: Assumptions;
}

export type ParseResult =
  | { ok: true; scenario: ScenarioFile }
  | { ok: false; error: string };

interface ScenarioInput {
  country: CountryCode;
  profile: Profile;
  accounts: Account[];
  incomeStreams: IncomeStream[];
  assumptions: Assumptions;
}

export function buildScenario(input: ScenarioInput, now: Date = new Date()): ScenarioFile {
  return {
    app: SCENARIO_APP_ID,
    schemaVersion: SCENARIO_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    country: input.country,
    profile: input.profile,
    accounts: input.accounts,
    incomeStreams: input.incomeStreams,
    assumptions: input.assumptions,
  };
}

export function scenarioFilename(now: Date = new Date()): string {
  return `retirement-plan-${now.toISOString().slice(0, 10)}.json`;
}

// ---------------------------------------------------------------------------
// Validation
//
// Files can be hand-edited or come from another machine, so every field is
// checked and unknown fields are dropped rather than written into localStorage.
// ---------------------------------------------------------------------------

class ValidationError extends Error {}

function fail(message: string): never {
  throw new ValidationError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function num(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`${label} must be a number.`);
  }
  return value;
}

function optionalNum(value: unknown, label: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  return num(value, label);
}

function str(value: unknown, label: string): string {
  if (typeof value !== 'string') fail(`${label} must be text.`);
  return value;
}

function optionalBool(value: unknown, label: string): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') fail(`${label} must be true or false.`);
  return value;
}

function oneOf<T extends string>(
  value: unknown,
  options: readonly T[],
  label: string
): T | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || !(options as readonly string[]).includes(value)) {
    fail(`${label} must be one of: ${options.map(o => `"${o}"`).join(', ')}.`);
  }
  return value as T;
}

function parseEmployer(value: unknown, label: string): EmployerContribution | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) fail(`${label} is not valid.`);
  if (!Array.isArray(value.matchTiers)) fail(`${label}.matchTiers must be a list.`);
  return {
    flatPercent: num(value.flatPercent, `${label}.flatPercent`),
    matchTiers: value.matchTiers.map((tier: unknown, i: number) => {
      const tierLabel = `${label}.matchTiers[${i}]`;
      if (!isRecord(tier)) fail(`${tierLabel} is not valid.`);
      return {
        rate: num(tier.rate, `${tierLabel}.rate`),
        upToPercent: num(tier.upToPercent, `${tierLabel}.upToPercent`),
      };
    }),
    annualMatchCap: optionalNum(value.annualMatchCap, `${label}.annualMatchCap`),
  };
}

function parseProfile(value: unknown, country: CountryCode): Profile {
  if (!isRecord(value)) fail('The file is missing its "profile" section.');

  const filingStatus = value.filingStatus;
  if (
    filingStatus !== undefined &&
    filingStatus !== 'single' &&
    filingStatus !== 'married_filing_jointly'
  ) {
    fail('profile.filingStatus must be "single" or "married_filing_jointly".');
  }

  return {
    country,
    currentAge: num(value.currentAge, 'profile.currentAge'),
    retirementAge: num(value.retirementAge, 'profile.retirementAge'),
    lifeExpectancy: num(value.lifeExpectancy, 'profile.lifeExpectancy'),
    region: str(value.region, 'profile.region'),
    filingStatus: filingStatus as FilingStatus | undefined,
    stateTaxRate: optionalNum(value.stateTaxRate, 'profile.stateTaxRate'),
    socialSecurityBenefit: optionalNum(
      value.socialSecurityBenefit,
      'profile.socialSecurityBenefit'
    ),
    socialSecurityStartAge: optionalNum(
      value.socialSecurityStartAge,
      'profile.socialSecurityStartAge'
    ),
    secondaryBenefitStartAge: optionalNum(
      value.secondaryBenefitStartAge,
      'profile.secondaryBenefitStartAge'
    ),
    secondaryBenefitAmount: optionalNum(
      value.secondaryBenefitAmount,
      'profile.secondaryBenefitAmount'
    ),
    salary: optionalNum(value.salary, 'profile.salary'),
    salaryGrowthRate: optionalNum(value.salaryGrowthRate, 'profile.salaryGrowthRate'),
    incomeSplitting: optionalBool(value.incomeSplitting, 'profile.incomeSplitting'),
  };
}

function parseAccount(value: unknown, index: number): Account {
  if (!isRecord(value)) fail(`Account #${index + 1} is not valid.`);

  const label = `accounts[${index}]`;
  if (!isAccountType(value.type)) {
    fail(`${label}.type is not a recognized account type ("${String(value.type)}").`);
  }

  const withdrawalRules = value.withdrawalRules;
  let parsedRules: Account['withdrawalRules'];
  if (withdrawalRules !== undefined && withdrawalRules !== null) {
    if (!isRecord(withdrawalRules)) fail(`${label}.withdrawalRules is not valid.`);
    parsedRules = {
      startAge: num(withdrawalRules.startAge, `${label}.withdrawalRules.startAge`),
    };
  }

  return {
    id: str(value.id, `${label}.id`),
    name: str(value.name, `${label}.name`),
    type: value.type as AccountType,
    balance: num(value.balance, `${label}.balance`),
    annualContribution: num(value.annualContribution, `${label}.annualContribution`),
    contributionGrowthRate: num(
      value.contributionGrowthRate,
      `${label}.contributionGrowthRate`
    ),
    returnRate: num(value.returnRate, `${label}.returnRate`),
    contributionMode: oneOf(
      value.contributionMode,
      ['amount', 'salaryPercent'] as const,
      `${label}.contributionMode`
    ),
    contributionPercent: optionalNum(value.contributionPercent, `${label}.contributionPercent`),
    employer: parseEmployer(value.employer, `${label}.employer`),
    hsaCoverage: oneOf(value.hsaCoverage, ['self', 'family'] as const, `${label}.hsaCoverage`),
    salary: optionalNum(value.salary, `${label}.salary`),
    salaryGrowthRate: optionalNum(value.salaryGrowthRate, `${label}.salaryGrowthRate`),
    contributionEndAge: optionalNum(value.contributionEndAge, `${label}.contributionEndAge`),
    spouse: optionalBool(value.spouse, `${label}.spouse`),
    employerContributionsRoth: optionalBool(
      value.employerContributionsRoth,
      `${label}.employerContributionsRoth`
    ),
    employerMatchPercent: optionalNum(
      value.employerMatchPercent,
      `${label}.employerMatchPercent`
    ),
    employerMatchLimit: optionalNum(value.employerMatchLimit, `${label}.employerMatchLimit`),
    withdrawalRules: parsedRules,
    costBasis: optionalNum(value.costBasis, `${label}.costBasis`),
  };
}

function parseIncomeStream(value: unknown, index: number): IncomeStream {
  if (!isRecord(value)) fail(`Income stream #${index + 1} is not valid.`);

  const label = `incomeStreams[${index}]`;
  if (!isIncomeTaxTreatment(value.taxTreatment)) {
    fail(`${label}.taxTreatment is not recognized ("${String(value.taxTreatment)}").`);
  }

  return {
    id: str(value.id, `${label}.id`),
    name: str(value.name, `${label}.name`),
    monthlyAmount: num(value.monthlyAmount, `${label}.monthlyAmount`),
    startAge: num(value.startAge, `${label}.startAge`),
    endAge: optionalNum(value.endAge, `${label}.endAge`),
    taxTreatment: value.taxTreatment,
    inflationAdjusted: optionalBool(value.inflationAdjusted, `${label}.inflationAdjusted`),
  };
}

function parseSpendingSteps(value: unknown): Assumptions['spendingSteps'] {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) fail('assumptions.spendingSteps must be a list.');
  return value.map((step: unknown, i: number) => {
    const label = `assumptions.spendingSteps[${i}]`;
    if (!isRecord(step)) fail(`${label} is not valid.`);
    return {
      fromAge: num(step.fromAge, `${label}.fromAge`),
      annualSpending: num(step.annualSpending, `${label}.annualSpending`),
    };
  });
}

function parseAssumptions(value: unknown): Assumptions {
  if (!isRecord(value)) fail('The file is missing its "assumptions" section.');
  return {
    inflationRate: num(value.inflationRate, 'assumptions.inflationRate'),
    safeWithdrawalRate: num(value.safeWithdrawalRate, 'assumptions.safeWithdrawalRate'),
    retirementReturnRate: num(
      value.retirementReturnRate,
      'assumptions.retirementReturnRate'
    ),
    spendingMode: oneOf(
      value.spendingMode,
      ['withdrawalRate', 'amount'] as const,
      'assumptions.spendingMode'
    ),
    annualSpending: optionalNum(value.annualSpending, 'assumptions.annualSpending'),
    spendingSteps: parseSpendingSteps(value.spendingSteps),
    conservativeReturnSpread: optionalNum(
      value.conservativeReturnSpread,
      'assumptions.conservativeReturnSpread'
    ),
    optimisticReturnSpread: optionalNum(
      value.optimisticReturnSpread,
      'assumptions.optimisticReturnSpread'
    ),
  };
}

export function parseScenario(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file isn't valid JSON." };
  }

  try {
    if (!isRecord(raw)) fail('The file does not contain a saved plan.');

    if (raw.app !== SCENARIO_APP_ID) {
      fail("That file wasn't saved by Retirement Planner.");
    }

    const schemaVersion = num(raw.schemaVersion, 'schemaVersion');
    if (schemaVersion > SCENARIO_SCHEMA_VERSION) {
      fail(
        `That file was saved by a newer version of Retirement Planner (format v${schemaVersion}; this version reads up to v${SCENARIO_SCHEMA_VERSION}).`
      );
    }
    if (schemaVersion < 1) {
      fail(`Unrecognized file format version (v${schemaVersion}).`);
    }

    if (raw.country !== 'US' && raw.country !== 'CA') {
      fail('The file does not specify a supported country (expected "US" or "CA").');
    }
    const country: CountryCode = raw.country;

    if (!Array.isArray(raw.accounts)) fail('The file is missing its "accounts" list.');
    if (!Array.isArray(raw.incomeStreams)) {
      fail('The file is missing its "incomeStreams" list.');
    }

    const scenario: ScenarioFile = {
      app: SCENARIO_APP_ID,
      schemaVersion,
      exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : '',
      country,
      profile: parseProfile(raw.profile, country),
      accounts: raw.accounts.map(parseAccount),
      incomeStreams: raw.incomeStreams.map(parseIncomeStream),
      assumptions: parseAssumptions(raw.assumptions),
    };

    return { ok: true, scenario };
  } catch (error) {
    if (error instanceof ValidationError) {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: 'That file could not be read as a saved plan.' };
  }
}
