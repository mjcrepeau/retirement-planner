import { useId } from 'react';
import { Assumptions, SpendingMode, SpendingStep } from '../types';
import { NumberInput } from './NumberInput';
import { Tooltip } from './Tooltip';
import { Collapse } from './Collapse';
import { DEFAULT_RETURN_SPREAD } from '../utils/returnScenarios';
import { nextSpendingStep, orderSpendingSteps, spendingStepErrors } from '../utils/spending';

interface AssumptionsFormProps {
  assumptions: Assumptions;
  onChange: (assumptions: Assumptions) => void;
  /** First retirement age, so a new spending change starts after it. */
  retirementAge: number;
  /**
   * What the plan spends in its first retirement year, after tax in today's dollars:
   * the starting amount when switching to "Amount I'll spend".
   */
  currentSpendingToday: number;
}

const SPENDING_MODES: { id: SpendingMode; label: string }[] = [
  { id: 'withdrawalRate', label: 'A % of the portfolio (withdrawal rate)' },
  { id: 'amount', label: 'An amount I’ll spend, after tax' },
];

const roundToThousand = (value: number) => Math.round(value / 1000) * 1000;

export function AssumptionsForm({
  assumptions,
  onChange,
  retirementAge,
  currentSpendingToday,
}: AssumptionsFormProps) {
  const formId = useId();
  const handleChange = (field: keyof Assumptions, value: number) => {
    onChange({
      ...assumptions,
      [field]: value,
    });
  };

  const amountMode = assumptions.spendingMode === 'amount';
  const steps = assumptions.spendingSteps ?? [];

  const setMode = (mode: SpendingMode) => {
    onChange({
      ...assumptions,
      spendingMode: mode,
      // Switching to an amount starts from what the plan spends now.
      annualSpending:
        mode === 'amount' && assumptions.annualSpending === undefined
          ? roundToThousand(currentSpendingToday)
          : assumptions.annualSpending,
    });
  };

  // The list is kept in age order, so it reads as the timeline it is.
  const setSteps = (next: SpendingStep[]) =>
    onChange({ ...assumptions, spendingSteps: orderSpendingSteps(next) });
  const stepErrors = spendingStepErrors(steps, retirementAge);

  const addStep = () => {
    setSteps([...steps, nextSpendingStep(steps, assumptions.annualSpending ?? 0, retirementAge)]);
  };

  return (
    <div>
      <div className="space-y-3.5">
        <div>
          <label className="field-label" htmlFor={`${formId}-inflation-rate`}>
            Inflation rate (%)
            <Tooltip text="Expected annual inflation rate" />
          </label>
          <NumberInput
            id={`${formId}-inflation-rate`}
            value={assumptions.inflationRate}
            onChange={(val) => handleChange('inflationRate', val)}
            min={0}
            max={10}
            isPercentage
            decimals={1}
            defaultValue={0.03}
            className="field"
          />
          <p className="field-hint">Historical average: ~3%</p>
        </div>

        <div>
          <label className="field-label" htmlFor={`${formId}-return-in-retirement`}>
            Return in retirement (%)
            <Tooltip text="Yearly return on every account from retirement on, in place of each account's expected return (typically more conservative)." />
          </label>
          <NumberInput
            id={`${formId}-return-in-retirement`}
            value={assumptions.retirementReturnRate}
            onChange={(val) => handleChange('retirementReturnRate', val)}
            min={0}
            max={15}
            isPercentage
            decimals={1}
            defaultValue={0.05}
            className="field"
          />
          <p className="field-hint">Conservative assumption: 5%. Every account earns this from retirement; each account’s expected return applies until then.</p>
        </div>

        <div>
          <h4 className="text-ui font-semibold text-ink mb-2.5">
            Return scenarios
            <Tooltip text="The Returns switch above the results shifts every account's expected return and the Return in retirement by these amounts, to see the plan with weaker or stronger markets." />
          </h4>
          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <label className="field-label" htmlFor={`${formId}-conservative-pts`}>Conservative (− pts)</label>
              <NumberInput
                id={`${formId}-conservative-pts`}
                value={assumptions.conservativeReturnSpread ?? DEFAULT_RETURN_SPREAD}
                onChange={(val) => handleChange('conservativeReturnSpread', val)}
                min={0}
                max={10}
                isPercentage
                decimals={1}
                defaultValue={DEFAULT_RETURN_SPREAD}
                className="field"
              />
            </div>
            <div>
              <label className="field-label" htmlFor={`${formId}-optimistic-pts`}>Optimistic (+ pts)</label>
              <NumberInput
                id={`${formId}-optimistic-pts`}
                value={assumptions.optimisticReturnSpread ?? DEFAULT_RETURN_SPREAD}
                onChange={(val) => handleChange('optimisticReturnSpread', val)}
                min={0}
                max={10}
                isPercentage
                decimals={1}
                defaultValue={DEFAULT_RETURN_SPREAD}
                className="field"
              />
            </div>
          </div>
          <p className="field-hint">Percentage points off every return.</p>
        </div>

        <div className="border-t border-hair pt-3.5">
          <h4 className="text-ui font-semibold text-ink mb-2.5">Retirement spending</h4>
          <div className="mb-3">
            <label className="field-label" htmlFor="spending-mode">
              Spend each year
            </label>
            <select
              id="spending-mode"
              value={amountMode ? 'amount' : 'withdrawalRate'}
              onChange={(e) => setMode(e.target.value as SpendingMode)}
              className="field"
            >
              {SPENDING_MODES.map(mode => (
                <option key={mode.id} value={mode.id}>{mode.label}</option>
              ))}
            </select>
          </div>

          {amountMode ? (
            <div className="space-y-3">
              <div>
                <label className="field-label" htmlFor="annual-spending">
                  Spending per year (today’s $)
                  <Tooltip text="What you plan to spend each year after tax, in today's dollars. Withdrawals are increased to cover the tax on them." />
                </label>
                <NumberInput
                  id="annual-spending"
                  value={assumptions.annualSpending ?? 0}
                  onChange={(val) => handleChange('annualSpending', val)}
                  min={0}
                  defaultValue={0}
                  className="field"
                />
                <p className="field-hint">
                  After tax, from retirement. Rises with inflation.
                </p>
              </div>

              <div>
                {steps.length > 0 && (
                  <>
                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_1.75rem] gap-x-3 items-end">
                      <span className="field-label">From age</span>
                      <span className="field-label">Spend per year (today’s $)</span>
                      <span aria-hidden="true" />
                    </div>
                    <ul className="space-y-2">
                      {steps.map((step, index) => (
                        <li
                          key={index}
                          className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_1.75rem] gap-x-3 items-center"
                        >
                          <NumberInput
                            value={step.fromAge}
                            onChange={(val) =>
                              setSteps(steps.map((s, i) => (i === index ? { ...s, fromAge: val } : s)))
                            }
                            min={Math.min(120, retirementAge + 1)}
                            max={120}
                            defaultValue={step.fromAge}
                            invalid={!!stepErrors[index]}
                            ariaLabel={`Spending change ${index + 1}: from age`}
                            className="field"
                          />
                          <NumberInput
                            value={step.annualSpending}
                            onChange={(val) =>
                              setSteps(steps.map((s, i) => (i === index ? { ...s, annualSpending: val } : s)))
                            }
                            min={0}
                            defaultValue={0}
                            ariaLabel={`Spending change ${index + 1}: spend per year`}
                            className="field"
                          />
                          <button
                            type="button"
                            onClick={() => setSteps(steps.filter((_, i) => i !== index))}
                            className="icon-btn w-7 h-7 hover:text-bad"
                            title="Remove change"
                            aria-label={`Remove spending change ${index + 1}`}
                          >
                            <svg className="w-[14px] h-[14px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                          </button>
                          {stepErrors[index] && (
                            <p className="field-error col-span-3">{stepErrors[index]}</p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <button type="button" onClick={addStep} className="btn btn-ghost mt-1 -ml-2">
                  Add a spending change
                </button>
                <p className="field-hint">
                  For a mortgage paid off, downsizing, or slowing down later in retirement.
                </p>
              </div>
            </div>
          ) : null}

          <Collapse open={!amountMode}>
            <div>
              <label className="field-label" htmlFor={`${formId}-safe-withdrawal-rate`}>
                Safe withdrawal rate (%)
                <Tooltip text="Share of the portfolio at retirement to spend in the first year of retirement, before tax. It then rises with inflation." />
              </label>
              <NumberInput
                id={`${formId}-safe-withdrawal-rate`}
                value={assumptions.safeWithdrawalRate}
                onChange={(val) => handleChange('safeWithdrawalRate', val)}
                min={1}
                max={10}
                isPercentage
                decimals={1}
                defaultValue={0.04}
                className="field"
              />
              <p className="field-hint">Traditional rule: 4%. This is total spending before tax: income streams and benefits count toward it and reduce withdrawals, and taxes come out of it.</p>
            </div>
          </Collapse>
        </div>
      </div>
    </div>
  );
}
