import type { ReactNode } from 'react';
import type { Assumptions, Profile } from '../types';
import type { CountryCode } from '../countries';
import type { PlanFixes as PlanFixesResult } from '../utils/planFixes';
import { activeSpendingSteps, spendsAmount } from '../utils/spending';
import { formatCurrency as formatCurrencyWithCode } from '../utils/format';
import { Figure } from './Figure';

interface PlanFixesProps {
  fixes: PlanFixesResult;
  profile: Profile;
  assumptions: Assumptions;
  country: CountryCode;
}

interface Row {
  label: string;
  value: string;
  note: ReactNode;
}

const formatPercent = (value: number) => `${(value * 100).toFixed(1)}%`;
const years = (count: number) => `${count} ${count === 1 ? 'year' : 'years'}`;

/**
 * What would make a plan last or, when it already does, how much room it
 * has: one row per input, each solved with the others left as entered.
 */
export function PlanFixes({ fixes, profile, assumptions, country }: PlanFixesProps) {
  const isCanada = country === 'CA';
  const formatCurrency = (value: number) => formatCurrencyWithCode(value, isCanada ? 'CAD' : 'USD');
  const { lasts, retirementAge, extraMonthlySavings, annualSpending, withdrawalRate } = fixes;
  const planned = profile.retirementAge;
  const amountMode = spendsAmount(assumptions);
  const steps = activeSpendingSteps(assumptions, planned);
  const benefits = isCanada ? 'CPP, OAS' : 'Social Security';
  const rows: Row[] = [];

  if (retirementAge) {
    const { value } = retirementAge;
    // Moving retirement past a spending change drops it, as in the form.
    const dropped = value === null || !amountMode ? [] : steps.filter(step => step.fromAge <= value);
    rows.push({
      label: lasts ? 'Retire earlier' : 'Retire later',
      value: value === null ? 'Not enough' : `Age ${value}`,
      note:
        value === null
          ? 'No later retirement age makes the plan last on its own.'
          : value === planned
            ? `As planned. Retiring at ${planned - 1} would leave the plan short.`
            : (
              <>
                {years(Math.abs(value - planned))} {value < planned ? 'earlier' : 'later'} than planned{value === profile.currentAge ? ', which is now' : ''}.
                {dropped.length > 0 &&
                  ` Your spending ${dropped.length === 1 ? 'change' : 'changes'} at ${dropped
                    .map(step => step.fromAge)
                    .join(' and ')} would no longer apply, since ${dropped.length === 1 ? 'it has' : 'they have'} to come after you retire.`}
              </>
            ),
    });
  }

  if (extraMonthlySavings) {
    const { value, returnRate } = extraMonthlySavings;
    rows.push({
      label: 'Save more',
      value: value === null ? 'Not enough' : `${formatCurrency(value)} a month`,
      note:
        value === null
          ? 'No amount of extra saving makes the plan last on its own.'
          : `Extra, in today's dollars, rising with inflation until you retire. Assumes a ${
              isCanada ? 'non-registered' : 'taxable'
            } account with a ${formatPercent(returnRate)} expected return.`,
    });
  }

  if (annualSpending) {
    const { value } = annualSpending;
    const base = assumptions.annualSpending ?? 0;
    const change = value === null ? 0 : Math.abs(value - base);
    const share = base > 0 ? ` (${Math.round((change / base) * 100)}%)` : '';
    rows.push({
      label: lasts ? 'Spend more' : 'Spend less',
      value: value === null ? 'No limit found' : value === 0 ? 'Under $100 a year' : `${formatCurrency(value)} a year`,
      note:
        value === null
          ? 'Income alone covers any amount tried.'
          : (
            <>
              {change < 1
                ? 'As planned, with no room for more.'
                : `${formatCurrency(change)}${share} ${value > base ? 'more' : 'less'} than planned, after tax, in today's dollars.`}
              {change >= 1 && base > 0 && steps.length > 0 &&
                ` Your later spending ${steps.length === 1 ? 'change moves' : 'changes move'} by the same share: ${steps
                  .map(step => `${formatCurrency(Math.floor(step.annualSpending * (value / base)))} from age ${step.fromAge}`)
                  .join(', ')}.`}
            </>
          ),
    });
  }

  if (withdrawalRate) {
    const { value } = withdrawalRate;
    const plannedRate = assumptions.safeWithdrawalRate;
    rows.push({
      label: lasts ? 'Spend more' : 'Spend less',
      value: value === null ? 'Not enough' : `${formatPercent(value)} a year`,
      note:
        value === null
          ? 'Even a 1% withdrawal rate leaves the plan short.'
          : Math.abs(value - plannedRate) < 1e-9
            ? 'The withdrawal rate you have now, with no room for more.'
            : `The highest withdrawal rate that lasts, against ${formatPercent(plannedRate)} now.`,
    });
  }

  if (rows.length === 0) return null;

  const through = `through age ${profile.lifeExpectancy}`;
  const caption = [
    lasts
      ? `The furthest you could go on ${rows.length === 1 ? 'this' : 'any one of these'} with everything else as entered and the money still lasting ${through}. That leaves little or no margin for weaker returns or a longer life.`
      : `${rows.length === 1 ? 'This' : 'Any one of these'} would make the money last ${through}, with everything else as entered.`,
    retirementAge
      ? `${benefits} and other income stay as entered, though a different retirement age could change what you receive.`
      : '',
    amountMode
      ? ''
      : `Your plan spends a share of the portfolio, so saving more raises spending too. To see ${
          lasts ? 'how early you could retire' : 'how much more to save'
        }, choose an amount to spend under Economic assumptions.`,
  ].filter(Boolean).join(' ');

  return (
    <Figure title={lasts ? 'How much room you have' : 'What would make it last'} caption={caption}>
      <dl className="border-t-[1.5px] border-b border-rule divide-y divide-hair">
        {rows.map(row => (
          <div
            key={row.label}
            className="grid gap-x-4 gap-y-1 px-4 sm:px-5 py-3.5 sm:grid-cols-[6rem_9.5rem_minmax(0,1fr)] sm:items-baseline"
          >
            <dt className="text-sm text-ink-2">{row.label}</dt>
            <dd className="num text-body font-semibold text-ink">{row.value}</dd>
            <dd className="num text-sm text-ink-2 max-w-[60ch]">{row.note}</dd>
          </div>
        ))}
      </dl>
    </Figure>
  );
}
