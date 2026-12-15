import { RRIF_MINIMUM_TABLE, RRIF_START_AGE, RRIF_FIRST_MINIMUM_AGE } from './constants';

/**
 * Get RRIF minimum withdrawal percentage for a given age.
 *
 * `ageAtStartOfYear` is the age on January 1 of the withdrawal year, which is
 * how the CRA prescribed-factor table is keyed. Below 71 the prescribed
 * factor is 1 / (90 − age); it only matters for a fund that is already a
 * RRIF or LIF.
 */
export function getRRIFMinimumPercentage(ageAtStartOfYear: number): number {
  if (ageAtStartOfYear < RRIF_START_AGE) {
    return ageAtStartOfYear < 90 ? 1 / (90 - ageAtStartOfYear) : 0;
  }

  const entry = RRIF_MINIMUM_TABLE.find(e => e.age === ageAtStartOfYear);
  if (entry) return entry.minimumPercentage;

  // For ages beyond the table (95+), use the maximum percentage
  if (ageAtStartOfYear >= 95) return 0.20; // 20%

  return 0;
}

/**
 * Calculate RRIF minimum withdrawal.
 *
 * `age` is the age attained during the withdrawal year; each year's rate is
 * set by age on January 1 (age - 1).
 *
 * A RRIF or LIF the holder already has owes a minimum every year, at any
 * age. RRSPs (and employer RRSPs, FHSAs) and LIRAs are modeled as converting
 * to a RRIF or LIF at the end of the year the holder turns 71 and follow the
 * same table: no minimum is due in the year a fund is opened, so their first
 * minimum falls in the year the holder turns 72. LIF withdrawal MAXIMUMS are
 * not modeled.
 */
export function calculateRRIFMinimum(age: number, balance: number, accountType: string): number {
  if (!isRRIFAccount(accountType)) return 0;
  if (!isConvertedFund(accountType) && age < RRIF_FIRST_MINIMUM_AGE) return 0;
  if (balance <= 0) return 0;

  const percentage = getRRIFMinimumPercentage(age - 1);
  return balance * percentage;
}

/**
 * Check if the account is already a RRIF or LIF (minimums apply now),
 * rather than an RRSP-family or LIRA account that converts at 71.
 */
export function isConvertedFund(accountType: string): boolean {
  return accountType === 'rrif' || accountType === 'lif';
}

/**
 * Check if RRSP must be converted to RRIF
 */
export function mustConvertRRSPToRRIF(age: number): boolean {
  return age >= RRIF_START_AGE;
}

/**
 * Check if account type is subject to RRIF-style minimums.
 * LIRA/LIF must convert to a LIF by 71 and follow the same minimum table.
 * Employer (group) RRSPs are RRSPs and convert the same way. FHSA balances
 * are modeled as transferred to an RRSP (see isTraditionalAccount), so they
 * follow RRSP rules too.
 */
export function isRRIFAccount(accountType: string): boolean {
  return (
    accountType === 'rrif' ||
    accountType === 'rrsp' ||
    accountType === 'employer_rrsp' ||
    accountType === 'fhsa' ||
    accountType === 'lif' ||
    accountType === 'lira'
  );
}
