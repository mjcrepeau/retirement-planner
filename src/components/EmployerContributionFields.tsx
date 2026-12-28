import { useId } from 'react';
import { EmployerContribution, MatchTier } from '../types';
import { NumberInput } from './NumberInput';
import { Tooltip } from './Tooltip';
import { formatCurrency } from '../utils/format';
import {
  fullMatchPercent,
  matchPercentOfSalary,
  normalizeTiers,
} from '../utils/employerContributions';

interface EmployerContributionFieldsProps {
  employer: EmployerContribution;
  onChange: (employer: EmployerContribution) => void;
  /** This year's salary, for the dollar readout. */
  salary: number;
  /** Your contribution this year, as a share of salary. */
  employeePercent: number;
  currency: string;
  /** The account is a spouse's: the contributions and the employer are theirs. */
  spouse?: boolean;
}

const percentLabel = (value: number) =>
  `${(value * 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;

/**
 * Editor for a salary-based employer formula: a flat share of pay, a stack of
 * match tiers ("100% of contributions up to 6% of pay"), and an optional
 * dollar cap on the match. A readout underneath states what the formula adds
 * at your current contribution.
 */
export function EmployerContributionFields({
  employer,
  onChange,
  salary,
  employeePercent,
  currency,
  spouse = false,
}: EmployerContributionFieldsProps) {
  const formId = useId();
  // Whose pay and employer the formula is about.
  const employerOf = spouse ? 'their employer' : 'your employer';
  const contributes = spouse ? 'your spouse contributes' : 'you contribute';
  const tiers = employer.matchTiers;

  const updateTier = (index: number, patch: Partial<MatchTier>) => {
    onChange({
      ...employer,
      matchTiers: tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)),
    });
  };

  const addTier = () => {
    // A new tier starts where the last one ends, at half the rate: the most
    // common second step ("then 50% of the next 2%").
    const last = tiers[tiers.length - 1];
    const tier: MatchTier = last
      ? { rate: Math.max(0, last.rate / 2), upToPercent: last.upToPercent + 0.02 }
      : { rate: 1, upToPercent: 0.03 };
    onChange({ ...employer, matchTiers: [...tiers, tier] });
  };

  const removeTier = (index: number) => {
    onChange({ ...employer, matchTiers: tiers.filter((_, i) => i !== index) });
  };

  const activeTiers = normalizeTiers(tiers);
  let match = matchPercentOfSalary(tiers, employeePercent);
  let matchCapped = false;
  if (employer.annualMatchCap && employer.annualMatchCap > 0 && salary > 0) {
    const capPercent = employer.annualMatchCap / salary;
    if (match > capPercent) {
      match = capPercent;
      matchCapped = true;
    }
  }
  const total = employer.flatPercent + match;
  const fullAt = fullMatchPercent(employer);
  const missingMatch = activeTiers.length > 0 && employeePercent + 1e-9 < fullAt;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 items-end">
        <div>
          <label className="field-label" htmlFor={`${formId}-flat-of-pay`}>
            Flat (% of pay)
            <Tooltip text={`Paid whether or not ${contributes}, sometimes called a non-elective or safe-harbor contribution. Enter 0 if ${employerOf} only matches.`} />
          </label>
          <NumberInput
            id={`${formId}-flat-of-pay`}
            value={employer.flatPercent}
            onChange={val => onChange({ ...employer, flatPercent: val })}
            min={0}
            max={25}
            isPercentage
            decimals={1}
            defaultValue={0}
            className="field"
          />
        </div>
        <div>
          <label className="field-label" htmlFor={`${formId}-match-cap-yr`}>
            Match cap ($/yr)
            <Tooltip text="Optional. Some plans cap the match at a dollar amount a year, in fixed dollars (not indexed to inflation). Leave at 0 for no cap." />
          </label>
          <NumberInput
            id={`${formId}-match-cap-yr`}
            value={employer.annualMatchCap ?? 0}
            onChange={val => onChange({ ...employer, annualMatchCap: val > 0 ? val : undefined })}
            min={0}
            defaultValue={0}
            className="field"
          />
        </div>
      </div>

      <div>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_1.75rem] gap-x-3 items-end">
          <span className="field-label">
            Match
            <Tooltip text={`What ${employerOf} adds for each dollar ${contributes}: 100% is dollar for dollar, 50% is 50 cents on the dollar.`} />
          </span>
          <span className="field-label">
            On {spouse ? 'their' : 'your'} pay up to
            <Tooltip text={`The match applies to what ${contributes} up to this share of ${spouse ? 'their' : 'your'} pay. Tiers stack: “100% up to 3%” then “50% up to 5%” matches the first 3% fully and the next 2% at half.`} />
          </span>
          <span aria-hidden="true" />
        </div>
        {tiers.length === 0 && (
          <p className="text-caption text-ink-2 mb-2">No match. Add a tier if {employerOf} matches what {spouse ? 'your spouse puts' : 'you put'} in.</p>
        )}
        <ul className="space-y-2">
          {tiers.map((tier, index) => (
            <li
              key={index}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_1.75rem] gap-x-3 items-center"
            >
              <NumberInput
                value={tier.rate}
                onChange={val => updateTier(index, { rate: val })}
                min={0}
                max={300}
                isPercentage
                decimals={0}
                defaultValue={1}
                ariaLabel={`Tier ${index + 1} match (%)`}
                className="field"
              />
              <NumberInput
                value={tier.upToPercent}
                onChange={val => updateTier(index, { upToPercent: val })}
                min={0}
                max={100}
                isPercentage
                decimals={1}
                defaultValue={0}
                ariaLabel={`Tier ${index + 1} applies to pay up to (%)`}
                className="field"
              />
              <button
                type="button"
                onClick={() => removeTier(index)}
                className="icon-btn w-7 h-7 hover:text-bad"
                title="Remove tier"
                aria-label={`Remove match tier ${index + 1}`}
              >
                <svg className="w-[14px] h-[14px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={addTier} className="btn btn-ghost mt-2 -ml-2">
          {tiers.length === 0 ? 'Add a match' : 'Add a tier'}
        </button>
      </div>

      {salary > 0 && (total > 0 || activeTiers.length > 0) && (
        <p className="field-hint num">
          At {percentLabel(employeePercent)} of pay, {employerOf} adds {percentLabel(total)}
          {' '}({formatCurrency(total * salary, currency)} this year)
          {matchCapped ? ', with the match at its cap' : ''}.
          {missingMatch && (
            <> {spouse ? 'Your spouse would need to contribute' : 'Contribute'} {percentLabel(fullAt)} to get the full match.</>
          )}
        </p>
      )}
    </div>
  );
}
