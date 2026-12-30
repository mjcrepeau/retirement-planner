import type { TaxBracket } from '../../types';

// The tax year these Canadian federal/provincial constants reflect. Update
// this alongside the brackets/amounts below when refreshing to a new tax
// year. All jurisdictions, including Quebec (QC) and Yukon (YT), reflect
// this year.
export const TAX_DATA_YEAR = 2027;

// 2027 Federal Tax Brackets (Canada; CRA indexation of 2.6% for 2027)
// The lowest federal rate dropped from 15% to 14.5% (mid-2025) and to 14%
// for 2026 and later years.
export const FEDERAL_TAX_BRACKETS: TaxBracket[] = [
  { min: 0, max: 60044, rate: 0.14 },
  { min: 60044, max: 120088, rate: 0.205 },
  { min: 120088, max: 186157, rate: 0.26 },
  { min: 186157, max: 265203, rate: 0.29 },
  { min: 265203, max: Infinity, rate: 0.33 },
];

// 2027 Basic Personal Amount (Federal, maximum amount)
export const FEDERAL_BASIC_PERSONAL_AMOUNT = 16879;

// Provincial/Territorial Tax Brackets and Basic Personal Amounts
// 2027 values for all jurisdictions, including Quebec (QC) and Yukon (YT).
// BC (2027–2030), MB (since 2025) and PE (never) do not index, so their 2027
// figures equal 2026's.

export const PROVINCIAL_TAX_BRACKETS: Record<string, TaxBracket[]> = {
  AB: [ // Alberta (2027; indexation capped at 2%)
    { min: 0, max: 62424, rate: 0.08 },
    { min: 62424, max: 157344, rate: 0.10 },
    { min: 157344, max: 188813, rate: 0.12 },
    { min: 188813, max: 251750, rate: 0.13 },
    { min: 251750, max: 377625, rate: 0.14 },
    { min: 377625, max: Infinity, rate: 0.15 },
  ],
  BC: [ // British Columbia (2027 - indexation paused 2027-2030, same as 2026)
    { min: 0, max: 50363, rate: 0.056 },
    { min: 50363, max: 100728, rate: 0.077 },
    { min: 100728, max: 115648, rate: 0.105 },
    { min: 115648, max: 140430, rate: 0.1229 },
    { min: 140430, max: 190405, rate: 0.147 },
    { min: 190405, max: 265545, rate: 0.168 },
    { min: 265545, max: Infinity, rate: 0.205 },
  ],
  MB: [ // Manitoba (2027 - indexation frozen since 2025, same as 2024)
    { min: 0, max: 47000, rate: 0.108 },
    { min: 47000, max: 100000, rate: 0.1275 },
    { min: 100000, max: Infinity, rate: 0.174 },
  ],
  NB: [ // New Brunswick (2027)
    { min: 0, max: 53693, rate: 0.094 },
    { min: 53693, max: 107388, rate: 0.14 },
    { min: 107388, max: 198902, rate: 0.16 },
    { min: 198902, max: Infinity, rate: 0.195 },
  ],
  NL: [ // Newfoundland and Labrador (2027)
    { min: 0, max: 46152, rate: 0.087 },
    { min: 46152, max: 92303, rate: 0.145 },
    { min: 92303, max: 164792, rate: 0.158 },
    { min: 164792, max: 230710, rate: 0.178 },
    { min: 230710, max: 294734, rate: 0.198 },
    { min: 294734, max: 589469, rate: 0.208 },
    { min: 589469, max: 1178938, rate: 0.213 },
    { min: 1178938, max: Infinity, rate: 0.218 },
  ],
  NS: [ // Nova Scotia (2027)
    { min: 0, max: 32080, rate: 0.0879 },
    { min: 32080, max: 64160, rate: 0.1495 },
    { min: 64160, max: 100827, rate: 0.1667 },
    { min: 100827, max: 162624, rate: 0.175 },
    { min: 162624, max: Infinity, rate: 0.21 },
  ],
  NT: [ // Northwest Territories (2027)
    { min: 0, max: 54381, rate: 0.059 },
    { min: 54381, max: 108765, rate: 0.086 },
    { min: 108765, max: 176827, rate: 0.122 },
    { min: 176827, max: Infinity, rate: 0.1405 },
  ],
  NU: [ // Nunavut (2027)
    { min: 0, max: 57252, rate: 0.04 },
    { min: 57252, max: 114503, rate: 0.07 },
    { min: 114503, max: 186156, rate: 0.09 },
    { min: 186156, max: Infinity, rate: 0.115 },
  ],
  ON: [ // Ontario (2027; the $150k and $220k thresholds are not indexed)
    { min: 0, max: 55023, rate: 0.0505 },
    { min: 55023, max: 110049, rate: 0.0915 },
    { min: 110049, max: 150000, rate: 0.1116 },
    { min: 150000, max: 220000, rate: 0.1216 },
    { min: 220000, max: Infinity, rate: 0.1316 },
  ],
  PE: [ // Prince Edward Island (2027 - not indexed, same as 2026; 20% top rate from 2026)
    { min: 0, max: 33928, rate: 0.095 },
    { min: 33928, max: 65820, rate: 0.1347 },
    { min: 65820, max: 106890, rate: 0.166 },
    { min: 106890, max: 142520, rate: 0.1762 },
    { min: 142520, max: 200000, rate: 0.19 },
    { min: 200000, max: Infinity, rate: 0.20 },
  ],
  QC: [ // Quebec (simplified - QC has its own tax system) (2027)
    { min: 0, max: 56055, rate: 0.14 },
    { min: 56055, max: 112105, rate: 0.19 },
    { min: 112105, max: 136410, rate: 0.24 },
    { min: 136410, max: Infinity, rate: 0.2575 },
  ],
  SK: [ // Saskatchewan (2027)
    { min: 0, max: 55950, rate: 0.105 },
    { min: 55950, max: 159856, rate: 0.125 },
    { min: 159856, max: Infinity, rate: 0.145 },
  ],
  YT: [ // Yukon (2027 - mirrors federal brackets for first three tiers)
    { min: 0, max: 60044, rate: 0.064 },
    { min: 60044, max: 120088, rate: 0.09 },
    { min: 120088, max: 186157, rate: 0.109 },
    { min: 186157, max: 500000, rate: 0.128 },
    { min: 500000, max: Infinity, rate: 0.15 },
  ],
};

// How each jurisdiction's brackets and basic personal amount are modeled in
// future years. 'cpi': indexed to inflation (the engine scales them by the
// assumed inflation rate); 'none': they stay at the figures above. Every
// province is 'cpi' today; 'none' is kept for a province whose freeze should
// be projected as permanent.
//
// Simplifications, all modeled as 'cpi':
// - AB indexes by the lesser of 2% and Alberta CPI (the "Alberta
//   escalator"); the cap is not modeled.
// - BC has paused indexation for 2027–2030 (Budget 2026), resuming in 2031.
//   Only a cumulative index factor reaches the tax code, not the year, so
//   the pause is not modeled.
// - SK's basic personal amount also gets legislated $500 increases through
//   2028 on top of indexation; only the indexation is modeled.
// - NS indexes since 2025.
// - MB removed indexation by statute from 2025 (Budget 2025), and PE has
//   never indexed (it raises its brackets in budgets instead). Holding their
//   brackets at today's dollars for a 30-to-55-year projection would assume
//   neither province ever adjusts them again, pushing ordinary incomes into
//   the top rates, so both are modeled as keeping pace with inflation.
// Ontario's two fixed thresholds (PROVINCIAL_FIXED_THRESHOLDS) are different:
// a deliberate freeze of the high-income thresholds, held since 2014.
export type ProvincialIndexation = 'cpi' | 'none';

export const PROVINCIAL_INDEXATION: Record<string, ProvincialIndexation> = {
  AB: 'cpi',
  BC: 'cpi',
  MB: 'cpi',
  NB: 'cpi',
  NL: 'cpi',
  NS: 'cpi',
  NT: 'cpi',
  NU: 'cpi',
  ON: 'cpi',
  PE: 'cpi',
  QC: 'cpi',
  SK: 'cpi',
  YT: 'cpi',
};

// Bracket thresholds fixed in law in a province that otherwise indexes:
// they stay at these amounts while the others grow.
export const PROVINCIAL_FIXED_THRESHOLDS: Record<string, number[]> = {
  ON: [150000, 220000],
};

// Ontario surtax (2027): 20% of basic ON tax above the first threshold plus
// 36% of basic ON tax above the second (both apply concurrently above the
// second threshold). Thresholds are indexed to inflation annually.
export const ONTARIO_SURTAX = {
  threshold1: 5940,
  rate1: 0.20,
  threshold2: 7603,
  rate2: 0.36,
};

// Ontario Health Premium: paid with Ontario income tax, per person, on
// taxable income. It rises in steps: from each `from`, `rate` of the income
// over it until the premium reaches `premium`, then flat to the next step.
// The amounts are fixed in the Ontario Taxation Act (unchanged since 2004)
// and are not indexed.
export const ONTARIO_HEALTH_PREMIUM = [
  { from: 20000, rate: 0.06, premium: 300 },
  { from: 36000, rate: 0.06, premium: 450 },
  { from: 48000, rate: 0.25, premium: 600 },
  { from: 72000, rate: 0.25, premium: 750 },
  { from: 200000, rate: 0.25, premium: 900 },
];

// Quebec abatement: QC residents receive a 16.5% reduction of basic federal
// tax (in lieu of federal cash transfers for provincially run programs).
export const QUEBEC_ABATEMENT_RATE = 0.165;

export const PROVINCIAL_BASIC_PERSONAL_AMOUNTS: Record<string, number> = {
  AB: 23225, // 2027
  BC: 13216, // 2027 (indexation paused 2027-2030, same as 2026)
  MB: 15780, // 2027 (frozen since 2025, same as 2024)
  NB: 14019, // 2027
  NL: 15495, // 2027 (Budget 2026 raised it to $15,000, then indexed)
  NS: 12350, // 2027
  NT: 18672, // 2027
  NU: 20170, // 2027
  ON: 13261, // 2027
  PE: 15000, // 2027 (not indexed)
  QC: 19549, // 2027
  SK: 21411, // 2027 (indexed plus the legislated $500 increase)
  YT: 16879, // 2027 (mirrors federal Basic Personal Amount)
};

// Credits for people 65 and older, 2027. Amounts are credit bases, valued at
// the lowest bracket rate like the basic personal amount.
// Sources: CRA indexation table (federal), the 2027 TD1 form of each province
// and territory, and Finances Québec's 2027 parameters (QC).
export const SENIOR_CREDIT_AGE = 65;

// Outside Quebec the age amount shrinks by 15% of net income over its
// threshold.
export const AGE_AMOUNT_REDUCTION_RATE = 0.15;

export interface SeniorCreditAmounts {
  ageAmount: number;
  /** Net income at which the age amount starts to shrink. */
  ageThreshold: number;
  /** Set where the law fixes the threshold while the amount is indexed (NS). */
  ageThresholdFixed?: boolean;
  /** The most pension income that earns the credit. */
  pensionAmount: number;
  /** Most pension amounts are fixed in law; set where it is indexed. */
  pensionIndexed?: boolean;
  /** A further amount at 65 that isn't income-tested (SK). */
  supplement?: number;
}

export const FEDERAL_SENIOR_CREDITS: SeniorCreditAmounts = {
  ageAmount: 9448, ageThreshold: 47639, pensionAmount: 2000,
};

// Quebec is separate (QUEBEC_SENIOR_CREDITS). Not modeled: Nova Scotia's
// $1,000 credit for seniors with taxable income under $24,000.
export const PROVINCIAL_SENIOR_CREDITS: Record<string, SeniorCreditAmounts> = {
  AB: { ageAmount: 6472, ageThreshold: 48179, pensionAmount: 1788, pensionIndexed: true },
  BC: { ageAmount: 5927, ageThreshold: 44119, pensionAmount: 1000 },
  MB: { ageAmount: 3728, ageThreshold: 27749, pensionAmount: 1000 },
  NB: { ageAmount: 6318, ageThreshold: 47035, pensionAmount: 1000 },
  NL: { ageAmount: 7378, ageThreshold: 40429, pensionAmount: 1000 },
  NS: { ageAmount: 6030, ageThreshold: 30828, ageThresholdFixed: true, pensionAmount: 1173 },
  NT: { ageAmount: 9133, ageThreshold: 47639, pensionAmount: 1000 },
  NU: { ageAmount: 12876, ageThreshold: 47639, pensionAmount: 2000 },
  ON: { ageAmount: 6475, ageThreshold: 48202, pensionAmount: 1834, pensionIndexed: true },
  PE: { ageAmount: 6510, ageThreshold: 36600, pensionAmount: 1000 },
  SK: { ageAmount: 6054, ageThreshold: 45069, pensionAmount: 1000, supplement: 3136 },
  YT: { ageAmount: 9448, ageThreshold: 47639, pensionAmount: 2000 },
};

// Quebec adds its age and retirement income amounts together and reduces the
// total by 18.75% of FAMILY net income over one threshold. The retirement
// amount is 1.25 × retirement income, up to its maximum. All are indexed.
// The amount for a person living alone is not modeled.
export const QUEBEC_SENIOR_CREDITS = {
  ageAmount: 4112,
  retirementAmount: 3653,
  retirementIncomeMultiple: 1.25,
  threshold: 44310,
  reductionRate: 0.1875,
};

// Canadian Provinces and Territories
export const CANADIAN_PROVINCES = [
  { code: 'AB', name: 'Alberta' },
  { code: 'BC', name: 'British Columbia' },
  { code: 'MB', name: 'Manitoba' },
  { code: 'NB', name: 'New Brunswick' },
  { code: 'NL', name: 'Newfoundland and Labrador' },
  { code: 'NS', name: 'Nova Scotia' },
  { code: 'NT', name: 'Northwest Territories' },
  { code: 'NU', name: 'Nunavut' },
  { code: 'ON', name: 'Ontario' },
  { code: 'PE', name: 'Prince Edward Island' },
  { code: 'QC', name: 'Quebec' },
  { code: 'SK', name: 'Saskatchewan' },
  { code: 'YT', name: 'Yukon' },
];

// RRIF Minimum Withdrawal Percentages (set by ITA regulation; unchanged since 2015)
export const RRIF_START_AGE = 71; // Must convert RRSP to RRIF by end of year turning 71
// No minimum is required in the year a RRIF is opened, so with conversion at
// 71 the first minimum withdrawal falls in the year the holder turns 72.
export const RRIF_FIRST_MINIMUM_AGE = RRIF_START_AGE + 1;

// Keyed by age on January 1 of the withdrawal year (the CRA convention).
export interface RRIFEntry {
  age: number;
  minimumPercentage: number;
}

export const RRIF_MINIMUM_TABLE: RRIFEntry[] = [
  { age: 71, minimumPercentage: 0.0528 },
  { age: 72, minimumPercentage: 0.0540 },
  { age: 73, minimumPercentage: 0.0553 },
  { age: 74, minimumPercentage: 0.0567 },
  { age: 75, minimumPercentage: 0.0582 },
  { age: 76, minimumPercentage: 0.0598 },
  { age: 77, minimumPercentage: 0.0617 },
  { age: 78, minimumPercentage: 0.0636 },
  { age: 79, minimumPercentage: 0.0658 },
  { age: 80, minimumPercentage: 0.0682 },
  { age: 81, minimumPercentage: 0.0708 },
  { age: 82, minimumPercentage: 0.0738 },
  { age: 83, minimumPercentage: 0.0771 },
  { age: 84, minimumPercentage: 0.0808 },
  { age: 85, minimumPercentage: 0.0851 },
  { age: 86, minimumPercentage: 0.0899 },
  { age: 87, minimumPercentage: 0.0955 },
  { age: 88, minimumPercentage: 0.1021 },
  { age: 89, minimumPercentage: 0.1099 },
  { age: 90, minimumPercentage: 0.1192 },
  { age: 91, minimumPercentage: 0.1306 },
  { age: 92, minimumPercentage: 0.1449 },
  { age: 93, minimumPercentage: 0.1634 },
  { age: 94, minimumPercentage: 0.1879 },
  { age: 95, minimumPercentage: 0.20 },
];

// CPP (Canada Pension Plan) Constants
// Maximum for a pension starting in January 2026. ESDC had not published the
// January 2027 maximum when the rest of this file moved to 2027; update it
// once it is out (usually late December).
export const CPP_MAX_MONTHLY = 1507.65; // At age 65
export const CPP_START_AGE_MIN = 60;
export const CPP_START_AGE_MAX = 70;
export const CPP_START_AGE_DEFAULT = 65;
export const CPP_EARLY_REDUCTION_RATE = 0.006; // 0.6% per month
export const CPP_LATE_INCREASE_RATE = 0.007; // 0.7% per month

// OAS (Old Age Security) Constants (2027)
export const OAS_MAX_MONTHLY = 765.55; // At age 65 (ages 65-74), January–March 2027
export const OAS_START_AGE_MIN = 65;
export const OAS_START_AGE_MAX = 70;
export const OAS_START_AGE_DEFAULT = 65;
export const OAS_DEFERRAL_INCREASE_RATE = 0.006; // 0.6% per month
// From the month after the 75th birthday the pension is 10% higher (since
// July 2022). The increase applies to the pension as paid, so a deferred
// pension gets 10% of its deferred amount. Modeled from the year the
// holder turns 75.
export const OAS_AGE_75_INCREASE_AGE = 75;
export const OAS_AGE_75_INCREASE_RATE = 0.10;
export const OAS_CLAWBACK_THRESHOLD = 97801; // 2027 income year threshold
export const OAS_CLAWBACK_RATE = 0.15; // 15% recovery tax
// Full elimination point for a non-deferred pension at ages 65-74 (reference
// only; the engine derives it from the 15% rate capped at the OAS received).
// threshold + 12 × OAS_MAX_MONTHLY / 15%; ESDC's own figure moves with the
// quarterly OAS rate.
export const OAS_CLAWBACK_ELIMINATION = 159045;

// Capital Gains Inclusion Rate
// The proposed increase to 66.67% for gains over $250k was deferred and
// ultimately cancelled in 2025; a flat 50% inclusion rate applies.
export const CAPITAL_GAINS_INCLUSION_RATE_DEFAULT = 0.50; // 50% of gains are taxable
