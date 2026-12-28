import type { Assumptions, Profile } from '../types';
import type { CountryCode } from '../countries';
import type { PlanFixes as PlanFixesResult } from '../utils/planFixes';
import { describePlanFixes } from '../utils/planFixText';
import { Figure } from './Figure';

interface PlanFixesProps {
  fixes: PlanFixesResult;
  profile: Profile;
  assumptions: Assumptions;
  country: CountryCode;
}

/**
 * What would make a plan last or, when it already does, how much room it
 * has: one row per input that can move, each solved with the others left as
 * entered.
 */
export function PlanFixes({ fixes, profile, assumptions, country }: PlanFixesProps) {
  const { title, rows, empty, caption } = describePlanFixes(fixes, profile, assumptions, country);

  return (
    <Figure title={title} caption={caption}>
      {rows.length === 0 ? (
        <p className="num text-body text-ink max-w-[72ch]">{empty}</p>
      ) : (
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
      )}
    </Figure>
  );
}
