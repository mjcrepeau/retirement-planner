import type { Profile } from '../types';
import { LOWER_RETURNS_BY, type AgeChance } from './riskModel';

/** The chances whose earliest retirement age is listed, highest first. */
const TARGETS = [90, 85, 80];

/** Percent to the nearest 5, all the precision an estimate like this has. */
export function roundedPercent(chance: number): number {
  return Math.round(chance * 20) * 5;
}

/** "85%", with "over 95%" and "under 5%" at the ends: no plan is certain. */
export function formatChance(chance: number): string {
  const percent = roundedPercent(chance);
  if (percent >= 100) return 'over 95%';
  if (percent <= 0) return 'under 5%';
  return `${percent}%`;
}

/** "an 85% chance", "a 70% chance", "over a 95% chance". */
export function chancePhrase(chance: number): string {
  const percent = roundedPercent(chance);
  if (percent >= 100) return 'over a 95% chance';
  if (percent <= 0) return 'under a 5% chance';
  return `about ${percent >= 80 && percent < 90 ? 'an' : 'a'} ${percent}% chance`;
}

/** What the chance hangs on: how far it moves if returns are a point lower, and what it leaves out. */
export function describeSensitivity(chance: number, lowerReturnsChance: number, lifeExpectancy: number): string {
  const lower = formatChance(lowerReturnsChance);
  const from = formatChance(chance);
  const change = lower === from
    ? `the chance would still be ${lower}`
    : `the chance would drop from ${from} to ${lower}`;
  return `If returns average ${LOWER_RETURNS_BY * 100} point a year less than assumed here, ${change}. Higher inflation or living past ${lifeExpectancy} would lower it too. Nobody knows these in advance, so use the chance to compare choices, not as a promise.`;
}

export interface RiskAgeRow {
  label: string;
  value: string;
  note: string;
}

const years = (count: number) => `${count} ${count === 1 ? 'year' : 'years'}`;

/**
 * The earliest retirement age that reaches each target chance. A target met
 * at the same age as a higher one says nothing more, so it is left out;
 * targets no tested age reaches are covered by one sentence.
 */
export function describeRiskAges(
  ages: AgeChance[],
  profile: Pick<Profile, 'currentAge' | 'retirementAge'>
): { rows: RiskAgeRow[]; unreached?: string } {
  const rows: RiskAgeRow[] = [];
  const last = ages[ages.length - 1];
  let unreachedTarget: number | null = null;
  let previousAge: number | null = null;

  for (const target of TARGETS) {
    // From this age on, every age tested meets the target.
    let index = ages.length;
    while (index > 0 && roundedPercent(ages[index - 1].chance) >= target) index--;
    if (index === ages.length) {
      unreachedTarget = target;
      continue;
    }
    const { age } = ages[index];
    if (age === previousAge) continue;
    previousAge = age;

    const away = age - profile.retirementAge;
    const notes = [
      away === 0 ? 'As planned' : `${years(Math.abs(away))} ${away < 0 ? 'earlier' : 'later'} than planned`,
    ];
    if (age === profile.currentAge) notes.push('your age today');
    rows.push({
      // About: chances are rounded, so 90% starts at 87.5%.
      label: chancePhrase(target / 100).replace('about', 'About'),
      // The first age tested may not be the earliest that would do.
      value: index === 0 && age > profile.currentAge ? `Age ${age} or earlier` : `Age ${age}`,
      note: `${notes.join(', ')}.`,
    });
  }

  if (unreachedTarget === null || !last) return { rows };
  return {
    rows,
    unreached: `Retiring as late as ${last.age} gives ${chancePhrase(last.chance)}, short of ${unreachedTarget}%.`,
  };
}
