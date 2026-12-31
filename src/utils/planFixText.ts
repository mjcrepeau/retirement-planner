import type { Assumptions, Profile } from '../types';
import type { CountryCode } from '../countries';
import { MAX_WITHDRAWAL_RATE, SPENDING_STEP, type PlanFixes } from './planFixes';
import { activeSpendingSteps, sortedSpendingSteps, spendsAmount } from './spending';
import { formatCurrency as formatCurrencyWithCode } from './format';

export interface PlanFixRow {
  label: string;
  value: string;
  /** The answer as a line of its own, for when it is the only row and the table is dropped. */
  lead: string;
  note: string;
}

export interface PlanFixText {
  title: string;
  /** Only changes that are open to the plan: none that repeats it, none that isn't enough. */
  rows: PlanFixRow[];
  /** What to say in place of the rows when there are none. */
  empty?: string;
  /** For a plan that lasts: the answers are limits, not advice. */
  warning?: string;
  caption?: string;
  /**
   * For a "% of portfolio" plan still working: why saving and retiring aren't
   * solved (`reason`), and where to go to see them (`question`, then `label`,
   * which opens Economic assumptions; print adds "under Economic assumptions").
   */
  nextStep?: { reason: string; question: string; label: string };
}

/** What a single row's section is called, in place of "How much room you have". */
const SINGLE_TITLES: Record<string, string> = {
  'Spend more': 'How much more you could spend',
  'Retire earlier': 'How much earlier you could retire',
};

/** One decimal, or two for a rate that has them ("3.85%"). */
function formatPercent(value: number): string {
  const percent = value * 100;
  const oneDecimal = percent.toFixed(1);
  return `${Math.abs(percent - Number(oneDecimal)) < 0.005 ? oneDecimal : percent.toFixed(2)}%`;
}

const years = (count: number) => `${count} ${count === 1 ? 'year' : 'years'}`;

const joinWith = (word: string, items: string[]) =>
  items.length < 3 ? items.join(` ${word} `) : `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** " (12%)", without rounding a real change to 0% or a partial cut to 100%. */
function changeShare(change: number, base: number, cut: boolean): string {
  if (base <= 0) return '';
  const percent = Math.round((change / base) * 100);
  if (percent < 1) return ' (less than 1%)';
  if (cut && percent >= 100) return ' (over 99%)';
  return ` (${percent}%)`;
}

/**
 * The words for "What would make it last" and "How much room you have". A
 * change that isn't open to the plan gets a short comment rather than a row:
 * one already at its limit, or one that wouldn't be enough on its own.
 */
export function describePlanFixes(
  fixes: PlanFixes,
  profile: Profile,
  assumptions: Assumptions,
  country: CountryCode
): PlanFixText {
  const isCanada = country === 'CA';
  const formatCurrency = (value: number) => formatCurrencyWithCode(value, isCanada ? 'CAD' : 'USD');
  const { lasts, retirementAge, extraMonthlySavings, annualSpending, withdrawalRate } = fixes;
  const planned = profile.retirementAge;
  const amountMode = spendsAmount(assumptions);
  const through = `through age ${profile.lifeExpectancy}`;
  const rows: PlanFixRow[] = [];
  /** A comment for each input of a lasting plan that is already at its limit. */
  const atLimit: string[] = [];
  /** Changes that can't make a short plan last by themselves. */
  const notEnough: string[] = [];

  if (retirementAge) {
    const { value } = retirementAge;
    if (value === null) {
      notEnough.push('retiring later');
    } else if (value === planned) {
      atLimit.push(`Age ${planned} is already the earliest you could retire.`);
    } else {
      const now = value === profile.currentAge ? ', which is now' : '';
      const notes = [`${years(Math.abs(value - planned))} ${value < planned ? 'earlier' : 'later'} than planned${now}.`];
      if (amountMode) {
        // Spending changes count only after retirement, so moving it later
        // drops the ones it passes and moving it earlier brings some in.
        const [from, to] = value > planned ? [planned, value] : [value, planned];
        const affected = sortedSpendingSteps(assumptions.spendingSteps).filter(
          step => step.fromAge > from && step.fromAge <= to
        );
        const one = affected.length === 1;
        const ages = joinWith('and', affected.map(step => String(step.fromAge)));
        if (affected.length > 0) {
          notes.push(
            value > planned
              ? `Your spending ${one ? 'change' : 'changes'} at ${ages} would no longer apply, since ${one ? 'it has' : 'they have'} to come after you retire.`
              : `Your spending ${one ? 'change' : 'changes'} at ${ages}, not used now, would apply.`
          );
        }
      }
      rows.push({
        label: lasts ? 'Retire earlier' : 'Retire later',
        value: `Age ${value}`,
        lead: lasts ? `As early as age ${value}` : `Retire at age ${value}`,
        note: notes.join(' '),
      });
    }
  }
  const showsAge = rows.length > 0;

  if (extraMonthlySavings) {
    const { value, returnRate } = extraMonthlySavings;
    if (value === null) {
      notEnough.push('saving more');
    } else {
      rows.push({
        label: 'Save more',
        value: `${formatCurrency(value)} a month`,
        lead: `Save ${formatCurrency(value)} more a month`,
        note: `Extra, in today's dollars, rising with inflation until you retire. Assumes a ${
          isCanada ? 'non-registered' : 'taxable'
        } account returning ${formatPercent(returnRate)} a year.`,
      });
    }
  }

  if (annualSpending) {
    const { value } = annualSpending;
    const base = assumptions.annualSpending ?? 0;
    if (value === null) {
      rows.push({
        label: 'Spend more',
        value: 'No limit found',
        lead: 'No limit found',
        note: 'Income alone covers any amount tried.',
      });
    } else if (lasts && value - base < SPENDING_STEP) {
      atLimit.push('Your spending is already about the most that would last.');
    } else if (!lasts && value <= 0) {
      notEnough.push('spending less');
    } else {
      const change = Math.abs(value - base);
      const steps = activeSpendingSteps(assumptions, planned);
      const notes = [
        `${formatCurrency(change)}${changeShare(change, base, !lasts)} ${lasts ? 'more' : 'less'} than planned, after tax, in today's dollars.`,
      ];
      if (base > 0 && steps.length > 0) {
        notes.push(
          `Your later spending ${steps.length === 1 ? 'change moves' : 'changes move'} by the same share: ${steps
            .map(step => `${formatCurrency(Math.floor(step.annualSpending * (value / base)))} from age ${step.fromAge}`)
            .join(', ')}.`
        );
      }
      rows.push({
        label: lasts ? 'Spend more' : 'Spend less',
        value: `${formatCurrency(value)} a year`,
        lead: `${lasts ? 'Up to' : 'Spend'} ${formatCurrency(value)} a year`,
        note: notes.join(' '),
      });
    }
  }

  if (withdrawalRate) {
    const { value } = withdrawalRate;
    const plannedRate = assumptions.safeWithdrawalRate;
    if (value === null) {
      notEnough.push('a lower withdrawal rate');
    } else if (Math.abs(value - plannedRate) < 1e-9) {
      atLimit.push(
        `Your ${formatPercent(plannedRate)} withdrawal rate is already the highest ${
          plannedRate >= MAX_WITHDRAWAL_RATE ? 'you can enter' : 'that would last'
        }.`
      );
    } else {
      // Dollars first: a rate alone reads as "6.3% more a year". They are the
      // first year's, after tax, so "about", and the rate is what to enter.
      const { spending, plannedSpending } = withdrawalRate;
      // To the $1,000 from $10,000 up, as the risk line above rounds the same
      // spending; the answer is rounded down, so it is never past the limit.
      const unit = (amount: number) => (amount >= 10000 ? 1000 : 100);
      const inDollars = spending !== null && plannedSpending !== null && spending >= 100 && plannedSpending >= 100;
      const answer = formatCurrency(Math.floor((spending ?? 0) / unit(spending ?? 0)) * unit(spending ?? 0));
      const now = formatCurrency(Math.round((plannedSpending ?? 0) / unit(plannedSpending ?? 0)) * unit(plannedSpending ?? 0));
      const rate = `${formatPercent(value)} withdrawal rate`;
      const limit = value >= MAX_WITHDRAWAL_RATE ? 'the highest you can enter, and it still lasts' : 'the highest that lasts';
      rows.push({
        label: lasts ? 'Spend more' : 'Spend less',
        value: inDollars ? `About ${answer} a year` : `${formatPercent(value)} a year`,
        lead: inDollars
          ? `${lasts ? 'Up to about' : 'Spend about'} ${answer} a year`
          : `${lasts ? 'Up to a' : 'Use a'} ${rate}`,
        note: inDollars
          ? `A ${rate}, ${limit}, against about ${now} (${formatPercent(plannedRate)}) now. After tax in the first year, in today's dollars.`
          : `${capitalize(limit)}, against ${formatPercent(plannedRate)} now.`,
      });
    }
  }

  const single = rows.length === 1;
  const title = lasts
    ? (single && SINGLE_TITLES[rows[0].label]) || 'How much room you have'
    : 'What would make it last';
  // Only while working: a retired plan has no saving or retiring left to solve.
  const nextStep =
    amountMode || planned <= profile.currentAge
      ? undefined
      : {
          reason: 'Your plan spends a share of the portfolio, so saving more raises spending too.',
          question: `Want to see ${lasts ? 'how early you could retire' : 'how much more to save'}?`,
          label: 'Choose an amount to spend',
        };

  if (rows.length === 0) {
    let empty: string;
    if (!lasts) {
      empty = `No single change makes the money last ${through}.${
        notEnough.length > 0
          ? ` ${capitalize(joinWith('or', notEnough))} is not enough${notEnough.length > 1 ? ' on its own' : ''}.`
          : ''
      }`;
    } else {
      empty = [`Your money lasts ${through}.`, ...atLimit].join(' ');
    }
    return { title, rows, empty, nextStep };
  }

  const warning = lasts
    ? `${
        single
          ? 'This is the limit, not a target: it assumes everything else goes as entered, and leaves'
          : 'These are limits, not targets: each assumes everything else goes as entered, and leaves'
      } little or no margin for weaker returns or a longer life.`
    : undefined;
  const caption = [
    ...atLimit,
    lasts ? '' : `${single ? 'This' : 'Any one of these'} would make the money last ${through}, with everything else as entered.`,
    notEnough.length > 0 ? `${capitalize(joinWith('or', notEnough))} would not be enough on its own.` : '',
    showsAge
      ? `${isCanada ? 'CPP, OAS' : 'Social Security'} and other income stay as entered, though a different retirement age could change what you receive.`
      : '',
  ].filter(Boolean).join(' ');
  return { title, rows, warning, caption: caption || undefined, nextStep };
}
