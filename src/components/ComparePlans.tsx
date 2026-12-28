import { useMemo } from 'react';
import type { ReturnScenario } from '../types';
import type { CountryCode, CountryConfig } from '../countries';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { usePlanChances, type PlanChance } from '../hooks/usePlanChances';
import { compareInputs, compareResults, evaluatePlan, type CompareRow } from '../utils/planCompare';
import { toRiskPlan } from '../utils/riskModel';
import { formatChance } from '../utils/riskText';
import type { PlanData } from '../utils/savedPlans';
import { spendsAmount } from '../utils/spending';
import { ChartCompare } from './ChartCompare';
import { COMPARE_LINES } from './compareLines';
import { Figure } from './Figure';

/** A plan, or one version of it, that can be put in a column. */
export interface CompareOption {
  key: string;
  label: string;
  data: PlanData;
}

interface ComparePlansProps {
  /** The country's plans, in the order they fill columns nobody has chosen. */
  options: CompareOption[];
  /** Keys chosen so far, by column. */
  chosen: string[];
  onChoose: (keys: string[]) => void;
  scenario: ReturnScenario;
  country: CountryCode;
  countryConfig: CountryConfig;
  /** Plans left out because they are for the other country. */
  otherCountryCount: number;
  onClose: () => void;
}

const formatPlanChance = (chance: PlanChance): string =>
  chance === 'running' ? '…' : typeof chance === 'number' ? formatChance(chance) : '–';

function LineSwatch({ index }: { index: number }) {
  const { color, dash } = COMPARE_LINES[index];
  return (
    <svg width="22" height="8" viewBox="0 0 22 8" className="shrink-0" aria-hidden="true">
      <line x1="0" y1="4" x2="22" y2="4" stroke={color} strokeWidth="2" strokeDasharray={dash} />
    </svg>
  );
}

/** Up to three plans side by side: what differs between them, and what comes of it. */
export function ComparePlans({
  options,
  chosen,
  onChoose,
  scenario,
  country,
  countryConfig,
  otherCountryCount,
  onClose,
}: ComparePlansProps) {
  // Three columns of figures don't fit a phone.
  const most = useMediaQuery('(min-width: 40rem)') ? 3 : 2;

  // A chosen plan can go away (deleted, or its edits saved). Two columns are
  // always filled when there are two plans to fill them.
  const columns = useMemo(() => {
    const picked = [...new Set(chosen)].flatMap(key => options.find(option => option.key === key) ?? []);
    for (const option of options) {
      if (picked.length >= 2) break;
      if (!picked.includes(option)) picked.push(option);
    }
    return picked.slice(0, most);
  }, [chosen, options, most]);

  const outcomes = useMemo(() => columns.map(({ data }) => evaluatePlan(data, scenario)), [columns, scenario]);
  const riskPlans = useMemo(
    () => columns.map(({ data }) => toRiskPlan({ ...data, countryConfig, scenario })),
    [columns, countryConfig, scenario]
  );
  const chances = usePlanChances(riskPlans);
  const inputs = useMemo(() => compareInputs(columns.map(({ data }) => data), scenario), [columns, scenario]);

  const back = (
    <button type="button" onClick={onClose} className="btn btn-ghost -mr-2">
      Close
    </button>
  );
  const otherCountryNote =
    otherCountryCount > 0
      ? ` ${otherCountryCount === 1 ? 'One plan' : `${otherCountryCount} plans`} for ${country === 'CA' ? 'the United States' : 'Canada'} can't be compared with these.`
      : '';

  if (columns.length < 2) {
    return (
      <Figure title="Compare plans" actions={back}>
        <p className="text-body text-ink-2 max-w-[64ch]">
          There is nothing to compare this plan with yet. Change some numbers and it is compared here with the saved version, or
          choose “Duplicate” in the plan menu to start another one.{otherCountryNote}
        </p>
      </Figure>
    );
  }

  const keys = columns.map(column => column.key);
  const unused = options.filter(option => !keys.includes(option.key));
  const results: CompareRow[] = [
    ...compareResults(outcomes.map(outcome => outcome.figures)),
    { label: 'Chance it lasts (about)', values: chances.map(formatPlanChance) },
  ];
  const testsPlannedSpending = columns.some(({ data }) => !spendsAmount(data.assumptions));

  const groups: { title: string; rows: CompareRow[]; empty?: string; strong?: boolean }[] = [
    { title: 'What’s different', rows: inputs, empty: 'Nothing. These plans have the same inputs.' },
    { title: 'Results', rows: results, strong: true },
  ];

  return (
    <>
      <Figure
        title="Compare plans"
        actions={back}
        caption={`Results are in today's dollars, so plans that retire at different ages can be compared.${
          testsPlannedSpending
            ? ' The chance it lasts tests a fixed amount of spending. For a plan that spends a percentage, that is what it starts out spending, unless its Risk tab sets another amount, so a smaller portfolio is tested on less spending.'
            : ''
        }${otherCountryNote}`}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 mb-5">
          {columns.map((column, i) => (
            <div key={i} className="flex items-center gap-2.5 w-full sm:w-auto sm:flex-1 sm:min-w-[9rem]">
              <LineSwatch index={i} />
              <select
                aria-label={`Plan ${i + 1}`}
                value={column.key}
                onChange={event => onChoose(keys.map((key, at) => (at === i ? event.target.value : key)))}
                className="field min-w-0 flex-1"
              >
                {options.map(option => (
                  <option key={option.key} value={option.key} disabled={option !== column && keys.includes(option.key)}>
                    {option.label}
                  </option>
                ))}
              </select>
              {i === 2 && (
                <button
                  type="button"
                  onClick={() => onChoose(keys.slice(0, 2))}
                  className="icon-btn w-7 h-7 shrink-0"
                  title="Remove"
                  aria-label={`Remove ${column.label}`}
                >
                  <svg className="w-[14px] h-[14px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}
            </div>
          ))}
          {columns.length < most && unused.length > 0 && (
            <button type="button" onClick={() => onChoose([...keys, unused[0].key])} className="btn btn-ghost">
              Add a plan
            </button>
          )}
        </div>

        <table className="w-full table-fixed border-t-[1.5px] border-b border-rule text-left">
          <colgroup>
            <col className={columns.length === 3 ? 'w-[28%]' : 'w-[34%]'} />
          </colgroup>
          <thead>
            <tr className="border-b border-hair-strong align-bottom">
              <td />
              {columns.map((column, i) => (
                <th key={i} scope="col" className="py-2.5 pl-3 text-ui font-semibold text-ink [overflow-wrap:anywhere]">
                  <span className="block mb-1"><LineSwatch index={i} /></span>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          {groups.map(group => (
            <tbody key={group.title} className="border-t border-hair-strong first-of-type:border-t-0">
              <tr>
                <th scope="colgroup" colSpan={columns.length + 1} className="type-label pt-4 pb-1.5">
                  {group.title}
                </th>
              </tr>
              {group.rows.length === 0 && (
                <tr>
                  <td colSpan={columns.length + 1} className="pb-3 text-sm text-ink-2">{group.empty}</td>
                </tr>
              )}
              {group.rows.map((row, at) => (
                  <tr key={at} className="border-t border-hair align-baseline">
                    <th scope="row" className="py-2.5 text-sm font-normal text-ink-2 [overflow-wrap:anywhere]">{row.label}</th>
                    {row.values.map((value, i) => (
                      <td
                        key={i}
                        className={`num py-2.5 pl-3 text-ink [overflow-wrap:anywhere] ${group.strong ? 'text-body font-semibold' : 'text-sm'}`}
                      >
                        {value === '…' ? <span className="text-ink-3" aria-label="Working it out">…</span> : value}
                      </td>
                    ))}
                  </tr>
              ))}
            </tbody>
          ))}
        </table>
      </Figure>

      <Figure
        title="Portfolio by age"
        caption="Total balance at the start of each year, in today's dollars."
      >
        <ChartCompare plans={columns.map((column, i) => ({ name: column.label, balances: outcomes[i].balances }))} />
      </Figure>
    </>
  );
}
