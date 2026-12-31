import type { Assumptions, Profile } from '../types';
import type { CountryCode } from '../countries';
import type { PlanFixes as PlanFixesResult } from '../utils/planFixes';
import { describePlanFixes } from '../utils/planFixText';
import { Figure } from './Figure';
import { NextStepButton } from './NextStepButton';

interface PlanFixesProps {
  fixes: PlanFixesResult;
  profile: Profile;
  assumptions: Assumptions;
  country: CountryCode;
  /** Opens Economic assumptions, where the spending mode is chosen. Without it (print) the step is a sentence. */
  onOpenAssumptions?: () => void;
}

/**
 * What would make a plan last or, when it already does, how much room it
 * has: one row per input that can move, each solved with the others left as
 * entered. A single answer is set as a line of its own rather than a
 * one-row table.
 */
export function PlanFixes({ fixes, profile, assumptions, country, onOpenAssumptions }: PlanFixesProps) {
  const { title, rows, empty, warning, caption, nextStep } = describePlanFixes(fixes, profile, assumptions, country);

  return (
    <Figure title={title}>
      {rows.length === 0 ? (
        <p className="num text-body text-ink max-w-[72ch]">{empty}</p>
      ) : rows.length === 1 ? (
        <div className="max-w-[72ch]">
          <p className="num type-heading text-ink">{rows[0].lead}</p>
          <p className="num text-sm text-ink-2 mt-1">{rows[0].note}</p>
        </div>
      ) : (
        <dl className="border-t-[1.5px] border-b border-rule divide-y divide-hair">
          {rows.map(row => (
            <div
              key={row.label}
              className="grid gap-x-4 gap-y-1 px-4 sm:px-5 py-3.5 sm:grid-cols-[6rem_11rem_minmax(0,1fr)] sm:items-baseline"
            >
              <dt className="text-sm text-ink-2">{row.label}</dt>
              <dd className="num text-body font-semibold text-ink">{row.value}</dd>
              <dd className="num text-sm text-ink-2 max-w-[60ch]">{row.note}</dd>
            </div>
          ))}
        </dl>
      )}
      {warning && <p className="text-ui text-ink mt-3 max-w-[72ch]">{warning}</p>}
      {caption && <p className="text-ui text-ink-2 mt-3 max-w-[72ch]">{caption}</p>}
      {nextStep && (
        <>
          <p className="text-ui text-ink-2 mt-3 max-w-[72ch]">
            {nextStep.reason} {nextStep.question}
            {!onOpenAssumptions && ` ${nextStep.label} under Economic assumptions.`}
          </p>
          {onOpenAssumptions && (
            <div className="mt-1 no-print">
              <NextStepButton onClick={onOpenAssumptions}>{nextStep.label}</NextStepButton>
            </div>
          )}
        </>
      )}
    </Figure>
  );
}
