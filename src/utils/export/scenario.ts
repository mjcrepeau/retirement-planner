import { localDateStamp } from '../format';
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
import { getCountryConfig, type CountryCode } from '../../countries';
import { DEFAULT_PROFILE } from '../constants';
import { REINVESTED_ID_MARKER } from '../reinvestment';
import { cleanPlanName, type PlanData, type SavedPlan } from '../savedPlans';

export const SCENARIO_APP_ID = 'retirement-planner';
// v2 added salary, percent-of-pay contributions, salary-based employer
// contributions, HSA coverage and fixed (non-indexed) income streams. v3 added
// the spending mode, amount and age steps, and the return scenario spreads.
// v4 added Roth employer contributions on Roth 401(k)s.
// v5 added per-account salary, contribution end age and spouse flag, and
// Canada's income splitting. v6 added the risk modeling settings. v7 added
// the plan's name and files holding several plans. Older files still load:
// every field added since v1 is optional.
export const SCENARIO_SCHEMA_VERSION = 7;

export interface ScenarioFile {
  app: typeof SCENARIO_APP_ID;
  schemaVersion: number;
  exportedAt: string;
  name?: string;
  country: CountryCode;
  profile: Profile;
  accounts: Account[];
  incomeStreams: IncomeStream[];
  assumptions: Assumptions;
}

/** One plan of a file that holds several: as saved, and its unsaved edits. */
export interface PlanFileEntry extends PlanData {
  name: string;
  edits?: PlanData;
}

/** Every plan in one file. */
export interface PlansFile {
  app: typeof SCENARIO_APP_ID;
  schemaVersion: number;
  exportedAt: string;
  plans: PlanFileEntry[];
}

export type ParseResult =
  | { ok: true; scenario: ScenarioFile }
  | { ok: false; error: string };

export type PlanFileResult =
  /** `name` is missing from files saved before plans had names. */
  | { ok: true; plans: { name?: string; saved: PlanData; edits?: PlanData }[] }
  | { ok: false; error: string };

type ScenarioInput = PlanData & { name?: string };

export function buildScenario(input: ScenarioInput, now: Date = new Date()): ScenarioFile {
  return {
    app: SCENARIO_APP_ID,
    schemaVersion: SCENARIO_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    ...(input.name !== undefined && { name: input.name }),
    country: input.country,
    profile: input.profile,
    accounts: input.accounts,
    incomeStreams: input.incomeStreams,
    assumptions: input.assumptions,
  };
}

export function buildPlansFile(plans: SavedPlan[], now: Date = new Date()): PlansFile {
  return {
    app: SCENARIO_APP_ID,
    schemaVersion: SCENARIO_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    // Starting numbers the user never saved have no saved version to keep.
    plans: plans.map(({ name, saved, edits, sample }) =>
      sample ? { name, ...(edits ?? saved) } : { name, ...saved, ...(edits && { edits }) }
    ),
  };
}

/**
 * Largest plan file we read. A real plan is a few kilobytes, and everything
 * a browser will store is about 5 MB; the cap keeps a wrong or hostile file
 * from being read into memory and parsed at all.
 */
export const MAX_SCENARIO_BYTES = 5 * 1024 * 1024;

/**
 * Call with `file.size` before reading the file. Returns an error message for
 * a file too large to be a saved plan, or null when it may be read.
 */
export function checkScenarioFileSize(bytes: number): string | null {
  return bytes > MAX_SCENARIO_BYTES
    ? "That file is too large to be a saved plan (the limit is 5 MB)."
    : null;
}

export function scenarioFilename(now: Date = new Date(), name = ''): string {
  // Letters and digits of any script; everything else becomes a hyphen.
  const slug = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  return `retirement-plan-${slug ? `${slug}-` : ''}${localDateStamp(now)}.json`;
}

export function plansFilename(now: Date = new Date()): string {
  return `retirement-plans-${localDateStamp(now)}.json`;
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

// Values are checked as well as types: the import is written to localStorage,
// so a bad value would stick (a life expectancy of 1e7 hangs every reload).

/** Ceiling on any dollar amount, far above any real plan. */
const MAX_AMOUNT = 1e12;
/** Returns can't fall below −100%; matches MIN_RETURN in returnScenarios.ts. */
const MIN_RETURN = -0.99;
const MAX_AGE = 120;

const percent = (value: number) => `${Math.round(value * 10000) / 100}%`;

function ageIn(value: number, label: string, min: number, max: number): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    fail(`${label} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

/** A whole age from 0 to 120. */
function age(value: unknown, label: string): number {
  return ageIn(num(value, label), label, 0, MAX_AGE);
}

function optionalAge(value: unknown, label: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  return age(value, label);
}

/** A dollar amount: zero or more. */
function amount(value: unknown, label: string): number {
  const n = num(value, label);
  if (n < 0) fail(`${label} must be an amount of zero or more.`);
  if (n > MAX_AMOUNT) fail(`${label} is too large (the limit is 1 trillion).`);
  return n;
}

function optionalAmount(value: unknown, label: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  return amount(value, label);
}

/** A rate as a decimal, within [min, max]. */
function rate(value: unknown, label: string, min: number, max: number): number {
  const n = num(value, label);
  if (n < min || n > max) {
    fail(`${label} must be from ${percent(min)} to ${percent(max)}.`);
  }
  return n;
}

function optionalRate(
  value: unknown,
  label: string,
  min: number,
  max: number
): number | undefined {
  if (value === undefined || value === null) return undefined;
  return rate(value, label, min, max);
}

/** A return or growth rate: −99% to 100% a year. */
const returnRate = (value: unknown, label: string) => rate(value, label, MIN_RETURN, 1);
const optionalReturnRate = (value: unknown, label: string) =>
  optionalRate(value, label, MIN_RETURN, 1);
/** A share of something (salary, income): 0% to 100%. */
const share = (value: unknown, label: string) => rate(value, label, 0, 1);
const optionalShare = (value: unknown, label: string) => optionalRate(value, label, 0, 1);
/** An employer match rate on your contribution: 0% to 500%. */
const MAX_MATCH_RATE = 5;

/**
 * Ids become object keys and export column keys, beside fixed keys such as
 * `total`. `~employer` marks the generated employer sub-account
 * (employerSubAccounts.ts), REINVESTED_ID_MARKER the account generated for
 * reinvested minimums, and `:employer` an export's employer column.
 */
const RESERVED_IDS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'total',
  'totalReal',
  'age',
  'year',
  'inflationFactor',
  'rmd',
  'penalties',
  'governmentBenefits',
]);

function id(value: unknown, label: string, seen: Set<string>): string {
  const text = str(value, label);
  if (text.length === 0) fail(`${label} must not be empty.`);
  if (RESERVED_IDS.has(text) || text.includes('~employer') || text.includes(REINVESTED_ID_MARKER) || text.endsWith(':employer')) {
    fail(`${label} ("${text}") is a reserved name.`);
  }
  if (seen.has(text)) fail(`${label} ("${text}") is used more than once.`);
  seen.add(text);
  return text;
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
    flatPercent: share(value.flatPercent, `${label}.flatPercent`),
    matchTiers: value.matchTiers.map((tier: unknown, i: number) => {
      const tierLabel = `${label}.matchTiers[${i}]`;
      if (!isRecord(tier)) fail(`${tierLabel} is not valid.`);
      return {
        rate: rate(tier.rate, `${tierLabel}.rate`, 0, MAX_MATCH_RATE),
        upToPercent: share(tier.upToPercent, `${tierLabel}.upToPercent`),
      };
    }),
    annualMatchCap: optionalAmount(value.annualMatchCap, `${label}.annualMatchCap`),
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

  // The inputs panel's limits. A retirement age below the current age is
  // allowed: it means already retired.
  const currentAge = ageIn(num(value.currentAge, 'profile.currentAge'), 'profile.currentAge', 18, 100);
  const retirementAge = ageIn(
    num(value.retirementAge, 'profile.retirementAge'),
    'profile.retirementAge',
    18,
    100
  );
  const lifeExpectancy = ageIn(
    num(value.lifeExpectancy, 'profile.lifeExpectancy'),
    'profile.lifeExpectancy',
    18,
    MAX_AGE
  );
  if (lifeExpectancy < Math.max(currentAge, retirementAge)) {
    fail(
      `profile.lifeExpectancy (${lifeExpectancy}) must be at least the ${
        currentAge > retirementAge ? 'current' : 'retirement'
      } age (${Math.max(currentAge, retirementAge)}).`
    );
  }

  // Files saved before Canada was supported have no region: use the
  // country's default, as getCountryDefaultPlan does (and as the province
  // picker does for an empty one).
  const config = getCountryConfig(country);
  let region: string;
  if (value.region === undefined || value.region === null || value.region === '') {
    region = config.getDefaultProfile().region ?? DEFAULT_PROFILE.region;
  } else {
    region = str(value.region, 'profile.region');
    if (!config.getRegions().some(r => r.code === region)) {
      fail(`profile.region "${region}" is not a ${country === 'CA' ? 'province or territory' : 'state'} of ${config.name}.`);
    }
  }

  return {
    country,
    currentAge,
    retirementAge,
    lifeExpectancy,
    region,
    filingStatus: filingStatus as FilingStatus | undefined,
    stateTaxRate: optionalShare(value.stateTaxRate, 'profile.stateTaxRate'),
    socialSecurityBenefit: optionalAmount(
      value.socialSecurityBenefit,
      'profile.socialSecurityBenefit'
    ),
    socialSecurityStartAge: optionalAge(
      value.socialSecurityStartAge,
      'profile.socialSecurityStartAge'
    ),
    secondaryBenefitStartAge: optionalAge(
      value.secondaryBenefitStartAge,
      'profile.secondaryBenefitStartAge'
    ),
    secondaryBenefitAmount: optionalAmount(
      value.secondaryBenefitAmount,
      'profile.secondaryBenefitAmount'
    ),
    salary: optionalAmount(value.salary, 'profile.salary'),
    salaryGrowthRate: optionalReturnRate(value.salaryGrowthRate, 'profile.salaryGrowthRate'),
    incomeSplitting: optionalBool(value.incomeSplitting, 'profile.incomeSplitting'),
  };
}

function parseAccount(
  value: unknown,
  index: number,
  country: CountryCode,
  seenIds: Set<string>
): Account {
  if (!isRecord(value)) fail(`Account #${index + 1} is not valid.`);

  const label = `accounts[${index}]`;
  if (!isAccountType(value.type)) {
    fail(`${label}.type is not a recognized account type ("${String(value.type)}").`);
  }
  const config = getCountryConfig(country);
  if (!config.accountTypes.some(t => t.type === value.type)) {
    fail(`${label}.type "${value.type}" is not an account type in ${config.name}.`);
  }

  const withdrawalRules = value.withdrawalRules;
  let parsedRules: Account['withdrawalRules'];
  if (withdrawalRules !== undefined && withdrawalRules !== null) {
    if (!isRecord(withdrawalRules)) fail(`${label}.withdrawalRules is not valid.`);
    parsedRules = {
      startAge: age(withdrawalRules.startAge, `${label}.withdrawalRules.startAge`),
    };
  }

  return {
    id: id(value.id, `${label}.id`, seenIds),
    name: str(value.name, `${label}.name`),
    type: value.type as AccountType,
    balance: amount(value.balance, `${label}.balance`),
    annualContribution: amount(value.annualContribution, `${label}.annualContribution`),
    contributionGrowthRate: returnRate(
      value.contributionGrowthRate,
      `${label}.contributionGrowthRate`
    ),
    returnRate: returnRate(value.returnRate, `${label}.returnRate`),
    contributionMode: oneOf(
      value.contributionMode,
      ['amount', 'salaryPercent'] as const,
      `${label}.contributionMode`
    ),
    contributionPercent: optionalShare(value.contributionPercent, `${label}.contributionPercent`),
    employer: parseEmployer(value.employer, `${label}.employer`),
    hsaCoverage: oneOf(value.hsaCoverage, ['self', 'family'] as const, `${label}.hsaCoverage`),
    salary: optionalAmount(value.salary, `${label}.salary`),
    salaryGrowthRate: optionalReturnRate(value.salaryGrowthRate, `${label}.salaryGrowthRate`),
    contributionEndAge: optionalAge(value.contributionEndAge, `${label}.contributionEndAge`),
    spouse: optionalBool(value.spouse, `${label}.spouse`),
    employerContributionsRoth: optionalBool(
      value.employerContributionsRoth,
      `${label}.employerContributionsRoth`
    ),
    employerMatchPercent: optionalRate(
      value.employerMatchPercent,
      `${label}.employerMatchPercent`,
      0,
      MAX_MATCH_RATE
    ),
    employerMatchLimit: optionalAmount(value.employerMatchLimit, `${label}.employerMatchLimit`),
    withdrawalRules: parsedRules,
    costBasis: optionalAmount(value.costBasis, `${label}.costBasis`),
  };
}

function parseIncomeStream(value: unknown, index: number, seenIds: Set<string>): IncomeStream {
  if (!isRecord(value)) fail(`Income stream #${index + 1} is not valid.`);

  const label = `incomeStreams[${index}]`;
  if (!isIncomeTaxTreatment(value.taxTreatment)) {
    fail(`${label}.taxTreatment is not recognized ("${String(value.taxTreatment)}").`);
  }

  return {
    id: id(value.id, `${label}.id`, seenIds),
    name: str(value.name, `${label}.name`),
    monthlyAmount: amount(value.monthlyAmount, `${label}.monthlyAmount`),
    startAge: age(value.startAge, `${label}.startAge`),
    endAge: optionalAge(value.endAge, `${label}.endAge`),
    taxTreatment: value.taxTreatment,
    inflationAdjusted: optionalBool(value.inflationAdjusted, `${label}.inflationAdjusted`),
  };
}

function parseSpendingSteps(value: unknown): Assumptions['spendingSteps'] {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) fail('assumptions.spendingSteps must be a list.');
  const ages = new Set<number>();
  return value.map((step: unknown, i: number) => {
    const label = `assumptions.spendingSteps[${i}]`;
    if (!isRecord(step)) fail(`${label} is not valid.`);
    // The inputs panel's limits for a step's age.
    const fromAge = ageIn(num(step.fromAge, `${label}.fromAge`), `${label}.fromAge`, 18, MAX_AGE);
    if (ages.has(fromAge)) fail(`${label}.fromAge: two spending steps start at age ${fromAge}.`);
    ages.add(fromAge);
    return {
      fromAge,
      annualSpending: amount(step.annualSpending, `${label}.annualSpending`),
    };
  });
}

/** Inflation: above −100% (prices can't fall to zero), at most 100%. */
function inflation(value: unknown): number {
  const label = 'assumptions.inflationRate';
  const n = num(value, label);
  if (n <= -1 || n > 1) fail(`${label} must be above -100% and at most 100%.`);
  return n;
}

function parseAssumptions(value: unknown): Assumptions {
  if (!isRecord(value)) fail('The file is missing its "assumptions" section.');
  return {
    inflationRate: inflation(value.inflationRate),
    safeWithdrawalRate: share(value.safeWithdrawalRate, 'assumptions.safeWithdrawalRate'),
    retirementReturnRate: returnRate(
      value.retirementReturnRate,
      'assumptions.retirementReturnRate'
    ),
    spendingMode: oneOf(
      value.spendingMode,
      ['withdrawalRate', 'amount'] as const,
      'assumptions.spendingMode'
    ),
    annualSpending: optionalAmount(value.annualSpending, 'assumptions.annualSpending'),
    spendingSteps: parseSpendingSteps(value.spendingSteps),
    conservativeReturnSpread: optionalShare(
      value.conservativeReturnSpread,
      'assumptions.conservativeReturnSpread'
    ),
    optimisticReturnSpread: optionalShare(
      value.optimisticReturnSpread,
      'assumptions.optimisticReturnSpread'
    ),
    marketSwings: oneOf(
      value.marketSwings,
      ['low', 'medium', 'high'] as const,
      'assumptions.marketSwings'
    ),
    riskSpending: optionalAmount(value.riskSpending, 'assumptions.riskSpending'),
  };
}

function parsePlanData(raw: Record<string, unknown>): PlanData {
  if (raw.country !== 'US' && raw.country !== 'CA') {
    fail('The file does not specify a supported country (expected "US" or "CA").');
  }
  const country: CountryCode = raw.country;

  if (!Array.isArray(raw.accounts)) fail('The file is missing its "accounts" list.');
  if (!Array.isArray(raw.incomeStreams)) {
    fail('The file is missing its "incomeStreams" list.');
  }

  const accountIds = new Set<string>();
  const streamIds = new Set<string>();
  return {
    country,
    profile: parseProfile(raw.profile, country),
    accounts: raw.accounts.map((account: unknown, i: number) =>
      parseAccount(account, i, country, accountIds)
    ),
    incomeStreams: raw.incomeStreams.map((stream: unknown, i: number) =>
      parseIncomeStream(stream, i, streamIds)
    ),
    assumptions: parseAssumptions(raw.assumptions),
  };
}

/** A plan's name, or undefined when the file gives none worth using. */
function parseName(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  return cleanPlanName(str(value, 'name')) || undefined;
}

/** Parses a file's text and checks it is one of ours, then reads it with `read`. */
function readFile<T>(text: string, read: (raw: Record<string, unknown>, schemaVersion: number) => T):
  { ok: true; value: T } | { ok: false; error: string } {
  // Characters, not bytes, but a guard for callers that skip the size check.
  const sizeError = checkScenarioFileSize(text.length);
  if (sizeError) return { ok: false, error: sizeError };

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
    if (!Number.isInteger(schemaVersion)) {
      fail(`Unrecognized file format version (v${schemaVersion}).`);
    }
    if (schemaVersion > SCENARIO_SCHEMA_VERSION) {
      fail(
        `That file was saved by a newer version of Retirement Planner (format v${schemaVersion}; this version reads up to v${SCENARIO_SCHEMA_VERSION}).`
      );
    }
    if (schemaVersion < 1) {
      fail(`Unrecognized file format version (v${schemaVersion}).`);
    }
    return { ok: true, value: read(raw, schemaVersion) };
  } catch (error) {
    if (error instanceof ValidationError) {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: 'That file could not be read as a saved plan.' };
  }
}

/** Reads a file holding one plan. */
export function parseScenario(text: string): ParseResult {
  const result = readFile(text, (raw, schemaVersion): ScenarioFile => {
    const name = parseName(raw.name);
    return {
      app: SCENARIO_APP_ID,
      schemaVersion,
      exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : '',
      ...(name !== undefined && { name }),
      ...parsePlanData(raw),
    };
  });
  return result.ok ? { ok: true, scenario: result.value } : result;
}

/** Reads a file holding one plan or several. One bad plan refuses the whole file. */
export function parsePlanFile(text: string): PlanFileResult {
  const result = readFile(text, raw => {
    if (raw.plans === undefined) return [{ name: parseName(raw.name), saved: parsePlanData(raw) }];
    if (!Array.isArray(raw.plans)) fail('The "plans" section must be a list.');
    if (raw.plans.length === 0) fail('The file has no plans in it.');
    return raw.plans.map((entry: unknown, i: number) => {
      if (!isRecord(entry)) fail(`Plan #${i + 1} is not valid.`);
      const name = parseName(entry.name);
      try {
        const saved = parsePlanData(entry);
        if (entry.edits === undefined || entry.edits === null) return { name, saved };
        if (!isRecord(entry.edits)) fail('Its unsaved edits are not valid.');
        return { name, saved, edits: parsePlanData(entry.edits) };
      } catch (error) {
        if (error instanceof ValidationError) fail(`In ${name ? `"${name}"` : `plan #${i + 1}`}: ${error.message}`);
        throw error;
      }
    });
  });
  return result.ok ? { ok: true, plans: result.value } : result;
}
