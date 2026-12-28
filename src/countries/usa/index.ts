import type { CountryConfig, SeniorTaxContext, AccountTypeConfig, Region, AccountGroup, PenaltyInfo } from '../index';
import type { Profile } from '../../types';
import {
  calculateTotalFederalTax,
  calculateNetInvestmentIncomeTax,
  getStandardDeduction,
  getAdditionalStandardDeduction,
  calculateSeniorDeduction,
  getLowBracketFillTarget,
  calculateTaxableSocialSecurity,
} from './taxes';
import { calculateSocialSecurityBenefits } from './benefits';
import { calculateRMD } from './withdrawals';
import { US_STATES, getRMDStartAge } from './constants';
import { CHART_COLORS } from '../../utils/constants';
import { calculateStateTax } from '../../utils/taxes';

const US_ACCOUNT_TYPES: AccountTypeConfig[] = [
  {
    type: 'traditional_401k',
    label: 'Traditional 401(k)',
    taxTreatment: 'pretax',
    description: 'Employer-sponsored retirement account with pre-tax contributions',
  },
  {
    type: 'roth_401k',
    label: 'Roth 401(k)',
    taxTreatment: 'roth',
    description: 'Employer-sponsored retirement account with after-tax contributions',
  },
  {
    type: 'traditional_ira',
    label: 'Traditional IRA',
    taxTreatment: 'pretax',
    description: 'Individual retirement account with pre-tax contributions',
  },
  {
    type: 'roth_ira',
    label: 'Roth IRA',
    taxTreatment: 'roth',
    description: 'Individual retirement account with after-tax contributions',
  },
  {
    type: 'taxable',
    label: 'Taxable Brokerage',
    taxTreatment: 'taxable',
    description: 'Standard investment account with capital gains treatment',
  },
  {
    type: 'hsa',
    label: 'HSA',
    taxTreatment: 'hsa',
    description: 'Health Savings Account (triple tax-advantaged)',
  },
];

// Account groupings for display purposes
const USA_ACCOUNT_GROUPS: AccountGroup[] = [
  {
    id: 'traditional',
    label: 'Traditional Accounts',
    color: CHART_COLORS.pretax,
    accountTypes: ['traditional_401k', 'traditional_ira'],
    description: 'Pre-tax contributions, taxed on withdrawal',
  },
  {
    id: 'roth',
    label: 'Roth Accounts',
    color: CHART_COLORS.roth,
    accountTypes: ['roth_401k', 'roth_ira'],
    description: 'After-tax contributions, tax-free growth and withdrawals',
  },
  {
    id: 'taxable',
    label: 'Taxable Accounts',
    color: CHART_COLORS.taxable,
    accountTypes: ['taxable'],
    description: 'Capital gains taxed when withdrawn',
  },
  {
    id: 'hsa',
    label: 'HSA',
    color: CHART_COLORS.hsa,
    accountTypes: ['hsa'],
    description: 'Triple tax-advantaged health savings',
  },
];

export const USConfig: CountryConfig = {
  code: 'US',
  name: 'United States',
  flag: '🇺🇸',
  currency: 'USD',
  accountTypes: US_ACCOUNT_TYPES,

  calculateYearlyTaxes: (
    ordinaryIncome: number,
    capitalGains: number,
    profile: Profile,
    indexFactor: number = 1,
    taxableBenefitIncome: number = 0,
    senior?: SeniorTaxContext
  ): { federalTax: number; regionalTax: number; taxableIncome: number } => {
    const filingStatus = profile.filingStatus;
    // From 65: the additional standard deduction (indexed) and, through
    // 2028, the deduction for seniors (not indexed).
    const additionalDeduction = senior
      ? getAdditionalStandardDeduction(filingStatus, senior.age) * indexFactor
      : 0;
    const seniorDeduction = senior
      ? calculateSeniorDeduction(ordinaryIncome + capitalGains, filingStatus, senior.age, senior.year)
      : 0;
    // Regular income tax plus the 3.8% Net Investment Income Tax on gains
    // once MAGI passes its (unindexed) threshold.
    const federalTax =
      calculateTotalFederalTax(
        ordinaryIncome, capitalGains, filingStatus, indexFactor, additionalDeduction + seniorDeduction
      ) +
      calculateNetInvestmentIncomeTax(capitalGains, ordinaryIncome, filingStatus);
    const standardDeduction = getStandardDeduction(filingStatus) * indexFactor + additionalDeduction;
    // The flat state rate applies to income less the standard deduction
    // (with the 65+ addition, but not the temporary federal deduction for
    // seniors, which few states follow), leaving out Social Security, which
    // most states don't tax.
    const regionalTax = calculateStateTax(
      Math.max(0, ordinaryIncome - taxableBenefitIncome + capitalGains - standardDeduction),
      profile.stateTaxRate || 0
    );
    // Capital gains are fully includable for US income measurement purposes.
    const taxableIncome = ordinaryIncome + capitalGains;
    return { federalTax, regionalTax, taxableIncome };
  },

  getGovernmentBenefitTaxableRate: (): number => {
    // US Social Security: up to 85% of benefits are taxable. Used as a
    // planning estimate; the exact amount comes from the provisional-income
    // phase-in in getTaxableGovernmentBenefits.
    return 0.85;
  },

  getTaxableGovernmentBenefits: (
    governmentBenefitIncome: number,
    ssStreamIncome: number,
    otherOrdinaryIncome: number,
    profile: Profile
  ): number => {
    // Both pools are Social Security; apply the provisional-income
    // phase-in (0% → 50% → 85%) to the combined benefit.
    const totalSS = governmentBenefitIncome + ssStreamIncome;
    return calculateTaxableSocialSecurity(totalSS, otherOrdinaryIncome, profile.filingStatus);
  },

  getLowBracketFillTarget: (filingStatus?: string, _profile?: Profile, age?: number): number => {
    // Standard deduction + top of the 12% bracket gives good tax efficiency
    return getLowBracketFillTarget(filingStatus, age);
  },

  getRegions: (): Region[] => {
    return US_STATES;
  },

  calculateRetirementBenefits: (profile: Profile, currentAge: number, meansTestIncome: number) => {
    return calculateSocialSecurityBenefits(profile, currentAge, meansTestIncome);
  },

  getMinimumWithdrawal: (age: number, balance: number, accountType: string, birthYear?: number) => {
    return calculateRMD(age, balance, accountType, birthYear);
  },

  getRMDStartAge: (birthYear: number) => getRMDStartAge(birthYear),

  getDefaultProfile: () => ({
    country: 'US' as const,
    currentAge: 35,
    retirementAge: 65,
    lifeExpectancy: 90,
    filingStatus: 'married_filing_jointly' as const,
    stateTaxRate: 0.05,
  }),

  getAccountTypeLabel: (accountType: string): string => {
    const config = US_ACCOUNT_TYPES.find(a => a.type === accountType);
    return config?.label || accountType;
  },

  isTraditionalAccount: (accountType: string): boolean => {
    return accountType === 'traditional_401k' || accountType === 'traditional_ira';
  },

  supportsEmployerMatch: (accountType: string): boolean => {
    return accountType === 'traditional_401k' || accountType === 'roth_401k';
  },

  getAccountGroupings: (): AccountGroup[] => {
    return USA_ACCOUNT_GROUPS;
  },

  getPenaltyInfo: (accountType: string): PenaltyInfo => {
    const isTraditional = accountType === 'traditional_401k' || accountType === 'traditional_ira';
    return {
      penaltyAge: 59.5,
      penaltyRate: 0.10,
      appliesToAccountType: isTraditional,
    };
  },

  calculateEarlyWithdrawalPenalty: (
    amount: number,
    accountType: string,
    age: number
  ): number => {
    const penaltyInfo = USConfig.getPenaltyInfo(accountType);
    if (age >= penaltyInfo.penaltyAge || !penaltyInfo.appliesToAccountType) {
      return 0;
    }
    return amount * penaltyInfo.penaltyRate;
  },
};
