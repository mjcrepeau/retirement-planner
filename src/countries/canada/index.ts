import type { CountryConfig, SeniorTaxContext, AccountTypeConfig, Region, AccountGroup, PenaltyInfo } from '../index';
import type { Profile } from '../../types';
import {
  calculateFederalIncomeTax,
  calculateProvincialIncomeTax,
  federalSeniorAmount,
  provincialSeniorAmount,
} from './taxes';
import { calculateCanadianRetirementBenefits } from './benefits';
import { calculateRRIFMinimum } from './withdrawals';
import {
  CANADIAN_PROVINCES,
  CPP_MAX_MONTHLY,
  OAS_MAX_MONTHLY,
  FEDERAL_TAX_BRACKETS,
  CAPITAL_GAINS_INCLUSION_RATE_DEFAULT,
  RRIF_FIRST_MINIMUM_AGE,
  QUEBEC_ABATEMENT_RATE,
  SENIOR_CREDIT_AGE,
} from './constants';
import { CHART_COLORS } from '../../utils/constants';

const CANADA_ACCOUNT_TYPES: AccountTypeConfig[] = [
  {
    type: 'rrsp',
    label: 'RRSP',
    taxTreatment: 'pretax',
    description: 'Registered Retirement Savings Plan (pre-tax contributions)',
  },
  {
    type: 'tfsa',
    label: 'TFSA',
    taxTreatment: 'roth',
    description: 'Tax-Free Savings Account (tax-free growth and withdrawals)',
  },
  {
    type: 'rrif',
    label: 'RRIF',
    taxTreatment: 'pretax',
    description: 'Registered Retirement Income Fund (converted from RRSP)',
  },
  {
    type: 'lira',
    label: 'LIRA',
    taxTreatment: 'pretax',
    description: 'Locked-In Retirement Account (from pension transfers)',
  },
  {
    type: 'lif',
    label: 'LIF',
    taxTreatment: 'pretax',
    description: 'Life Income Fund (converted from LIRA)',
  },
  {
    type: 'fhsa',
    label: 'FHSA',
    taxTreatment: 'pretax',
    description: 'First Home Savings Account. Modeled as a registered account: unused funds are assumed to transfer to an RRSP and are fully taxable on withdrawal',
  },
  {
    type: 'non_registered',
    label: 'Non-Registered',
    taxTreatment: 'taxable',
    description: 'Taxable investment account (capital gains treatment)',
  },
  {
    type: 'employer_rrsp',
    label: 'Employer RRSP',
    taxTreatment: 'pretax',
    description: 'RRSP with employer matching',
  },
];

// Account groupings for display purposes
const CANADA_ACCOUNT_GROUPS: AccountGroup[] = [
  {
    id: 'rrsp_rrif',
    label: 'RRSP/RRIF',
    color: CHART_COLORS.pretax,
    accountTypes: ['rrsp', 'rrif', 'employer_rrsp'],
    description: 'Tax-deferred retirement savings (RRSP converts to RRIF at 71)',
  },
  {
    id: 'tfsa',
    label: 'TFSA',
    color: CHART_COLORS.roth,
    accountTypes: ['tfsa'],
    description: 'Tax-Free Savings Account (tax-free growth and withdrawals)',
  },
  {
    id: 'lira_lif',
    label: 'LIRA/LIF',
    color: CHART_COLORS.locked,
    accountTypes: ['lira', 'lif'],
    description: 'Locked-in retirement accounts (from pension transfers)',
  },
  {
    id: 'fhsa',
    label: 'FHSA',
    color: CHART_COLORS.hsa,
    accountTypes: ['fhsa'],
    description: 'First Home Savings Account',
  },
  {
    id: 'non_registered',
    label: 'Non-Registered',
    color: CHART_COLORS.taxable,
    accountTypes: ['non_registered'],
    description: 'Taxable investment accounts',
  },
];

export const CAConfig: CountryConfig = {
  code: 'CA',
  name: 'Canada',
  flag: '🇨🇦',
  currency: 'CAD',
  accountTypes: CANADA_ACCOUNT_TYPES,

  calculateYearlyTaxes: (
    ordinaryIncome: number,
    capitalGains: number,
    profile: Profile,
    indexFactor: number = 1,
    _taxableBenefitIncome?: number,
    senior?: SeniorTaxContext
  ): { federalTax: number; regionalTax: number; taxableIncome: number } => {
    // A couple splitting income: two returns with half the income each, so
    // the tax is twice the tax on half. Each return gets its own brackets
    // and basic personal amount. An even split is the best case; the real
    // rules limit what can be moved between spouses, mostly before 65.
    const returns = profile.incomeSplitting ? 2 : 1;

    // Capital gains are included in taxable income at a flat 50% inclusion
    // rate and stack on top of ordinary income.
    const taxableCapitalGains = Math.max(0, capitalGains) * CAPITAL_GAINS_INCLUSION_RATE_DEFAULT;
    const taxableIncome = (ordinaryIncome + taxableCapitalGains) / returns;

    // Federal and provincial brackets each apply their own basic personal
    // amount exactly once against the combined taxable income.
    // From 65 each return also gets the age and pension income amounts.
    const region = profile.region || '';
    const seniorIncome = senior && senior.age >= SENIOR_CREDIT_AGE
      ? { netIncome: taxableIncome, pensionIncome: senior.pensionIncome / returns, householdSize: returns }
      : null;
    let federalTax = calculateFederalIncomeTax(
      taxableIncome,
      indexFactor,
      seniorIncome ? federalSeniorAmount(seniorIncome, indexFactor) : 0
    );
    const regionalTax = calculateProvincialIncomeTax(
      taxableIncome,
      region,
      indexFactor,
      seniorIncome ? provincialSeniorAmount(seniorIncome, region, indexFactor) : 0
    );

    // Quebec residents receive the 16.5% federal abatement.
    if (profile.region === 'QC') {
      federalTax *= 1 - QUEBEC_ABATEMENT_RATE;
    }

    return {
      federalTax: federalTax * returns,
      regionalTax: regionalTax * returns,
      taxableIncome: taxableIncome * returns,
    };
  },

  getGovernmentBenefitTaxableRate: (): number => {
    // CPP and OAS are fully taxable in Canada
    return 1.0;
  },

  getTaxableGovernmentBenefits: (
    governmentBenefitIncome: number,
    ssStreamIncome: number,
    _otherOrdinaryIncome: number,
    _profile: Profile
  ): number => {
    // CPP/OAS are 100% taxable. US Social Security received by a Canadian
    // resident is included at 85% under the Canada–US tax treaty, matching
    // the social_security stream treatment.
    return governmentBenefitIncome + ssStreamIncome * 0.85;
  },

  getLowBracketFillTarget: (_filingStatus?: string, profile?: Profile): number => {
    // Top of the first federal tax bracket. The basic personal amount is a
    // non-refundable credit, not a deduction, so it does not extend the
    // bracket: income up to this point is taxed at the lowest federal rate.
    // A couple splitting income has two first brackets to fill.
    return FEDERAL_TAX_BRACKETS[0].max * (profile?.incomeSplitting ? 2 : 1);
  },

  getRegions: (): Region[] => {
    return CANADIAN_PROVINCES;
  },

  calculateRetirementBenefits: (profile: Profile, currentAge: number, meansTestIncome: number, thresholdIndex?: number) => {
    return calculateCanadianRetirementBenefits(profile, currentAge, meansTestIncome, thresholdIndex);
  },

  getMinimumWithdrawal: (age: number, balance: number, accountType: string, _birthYear?: number) => {
    return calculateRRIFMinimum(age, balance, accountType);
  },

  // First RRIF minimum year (conversion at 71, first minimum the year after).
  // Does not depend on birth year in Canada. An account that is already a
  // RRIF or LIF owes minimums before this (calculateRRIFMinimum).
  getRMDStartAge: (_birthYear: number) => RRIF_FIRST_MINIMUM_AGE,

  getDefaultProfile: () => ({
    country: 'CA' as const,
    currentAge: 35,
    retirementAge: 65,
    lifeExpectancy: 90,
    region: 'ON', // Ontario as default
    // CPP (using SS field): the January 2026 maximum, since the 2027 figure
    // isn't out yet (see CPP_MAX_MONTHLY); the form says so.
    socialSecurityBenefit: CPP_MAX_MONTHLY * 12,
    socialSecurityStartAge: 65,
    secondaryBenefitStartAge: 65, // OAS
    secondaryBenefitAmount: OAS_MAX_MONTHLY * 12,
  }),

  getAccountTypeLabel: (accountType: string): string => {
    const config = CANADA_ACCOUNT_TYPES.find(a => a.type === accountType);
    return config?.label || accountType;
  },

  isTraditionalAccount: (accountType: string): boolean => {
    // FHSA: unused funds are assumed to transfer to an RRSP and are taxed
    // on withdrawal, so we treat it like a registered/traditional account.
    return ['rrsp', 'rrif', 'lira', 'lif', 'employer_rrsp', 'fhsa'].includes(accountType);
  },

  supportsEmployerMatch: (accountType: string): boolean => {
    return accountType === 'employer_rrsp';
  },

  getAccountGroupings: (): AccountGroup[] => {
    return CANADA_ACCOUNT_GROUPS;
  },

  getPenaltyInfo: (_accountType: string): PenaltyInfo => {
    // Canada does not have early withdrawal penalties like the US
    // Withholding tax is handled separately in tax calculations
    return {
      penaltyAge: 0,
      penaltyRate: 0,
      appliesToAccountType: false,
    };
  },

  calculateEarlyWithdrawalPenalty: (
    _amount: number,
    _accountType: string,
    _age: number
  ): number => {
    // Canada does not have early withdrawal penalties
    // Withholding tax is handled separately in tax calculations
    return 0;
  },
};
