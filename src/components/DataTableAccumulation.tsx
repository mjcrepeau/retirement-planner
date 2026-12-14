import { useState } from 'react';
import { Account, AccumulationResult, Assumptions, Profile, getTaxTreatment } from '../types';
import { useCountry } from '../contexts/CountryContext';
import { accumulationYearFlows, buildAccumulationTable, buildExportMeta } from '../utils/export';
import { CsvDownloadButton } from './CsvDownloadButton';
import { Figure } from './Figure';
import { SegmentedControl } from './SegmentedControl';
import { Collapse } from './Collapse';

interface DataTableAccumulationProps {
  accounts: Account[];
  result: AccumulationResult;
  profile: Profile;
  assumptions: Assumptions;
}

function formatCurrencyWithCode(value: number, currency: string = 'USD'): string {
  return new Intl.NumberFormat(currency === 'CAD' ? 'en-CA' : 'en-US', {
    style: 'currency',
    currency: currency,
    maximumFractionDigits: 0,
  }).format(value);
}

type ViewMode = 'summary' | 'balances' | 'contributions';

const VIEW_OPTIONS: { id: ViewMode; label: string }[] = [
  { id: 'summary', label: 'Summary' },
  { id: 'balances', label: 'Balances by account' },
  { id: 'contributions', label: 'Contributions' },
];

/*
 * Booktabs-style table set on the paper: a heavier rule above the header and
 * below the last row, a stronger rule under the header, hairlines between
 * rows, no vertical lines. Rules sit on the cells (border-separate) rather
 * than the rows so the sticky age column carries its own rules when the table
 * scrolls sideways.
 */
const TABLE = 'min-w-full border-separate border-spacing-0 border-y-[1.5px] border-rule text-sm';
const TBODY = '[&>tr:last-child>td]:border-b-0';
const ROW = 'group hover:bg-hover';
const CELL = 'py-2 px-2';
// The age column stays put while the rest scrolls under it, so it needs an
// opaque fill; bg-page repeats the viewport-fixed page texture so the column
// blends into the page. The row's hover wash sits beneath that fill, so it is
// layered back on top as a background image.
const STICKY = 'sticky left-0 bg-page';
const STICKY_HOVER = 'group-hover:bg-[linear-gradient(var(--hover),var(--hover))]';

const TH = `${CELL} align-bottom text-caption font-medium border-b border-hair-strong`;
const TH_AGE = `${TH} ${STICKY} text-left text-ink-2`;
const TD = `${CELL} num text-sm border-b border-hair`;
const TD_AGE = `${TD} ${STICKY} ${STICKY_HOVER} text-left text-ink`;
const TF = `${CELL} num text-sm font-semibold border-t border-hair-strong`;
const TF_LABEL = `${CELL} ${STICKY} text-left text-sm font-semibold text-ink border-t border-hair-strong`;

export function DataTableAccumulation({
  accounts,
  result,
  profile,
  assumptions,
}: DataTableAccumulationProps) {
  const { country } = useCountry();
  const currency = country === 'CA' ? 'CAD' : 'USD';
  const formatCurrency = (value: number) => formatCurrencyWithCode(value, currency);

  const [isExpanded, setIsExpanded] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('summary');
  const hasEmployer = (account: Account) =>
    result.yearlyBalances.some(year => (year.employerContributions[account.id] || 0) > 0);

  if (!result.yearlyBalances.length) return null;

  const flows = accumulationYearFlows(accounts, result);

  const buildCsvTable = () =>
    buildAccumulationTable(
      viewMode,
      accounts,
      result,
      buildExportMeta(profile, assumptions, country)
    );

  // Get color class based on tax treatment
  const getColorClass = (accountType: Account['type']): string => {
    const treatment = getTaxTreatment(accountType);
    switch (treatment) {
      case 'pretax': return 'text-pretax';
      case 'roth': return 'text-roth';
      case 'taxable': return 'text-taxable';
      case 'hsa': return 'text-hsa';
    }
  };

  return (
    <Figure
      title="Year-by-year data"
      actions={
        <div className="flex items-center gap-2">
          {isExpanded && <CsvDownloadButton getTable={buildCsvTable} />}
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            aria-expanded={isExpanded}
            aria-label="Year-by-year data"
            title={isExpanded ? 'Hide table' : 'Show table'}
            className="icon-btn"
          >
            <svg
              className={`w-5 h-5 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
        </div>
      }
    >
      <Collapse open={isExpanded}>
        {/* Scrolls sideways on narrow screens; the padding keeps focus rings unclipped. */}
        <div className="-mx-1 -mt-1 mb-3 p-1 overflow-x-auto scrollbar-hide">
          <SegmentedControl
            size="sm"
            label="Table view"
            options={VIEW_OPTIONS}
            value={viewMode}
            onChange={setViewMode}
          />
        </div>

        <div
          key={viewMode}
          role="tabpanel"
          aria-label={VIEW_OPTIONS.find(o => o.id === viewMode)?.label}
          className="fade-in overflow-x-auto"
        >
          {viewMode === 'summary' && (
            <>
              <table className={TABLE}>
                <thead>
                  <tr>
                    <th className={TH_AGE}>Age</th>
                    <th className={`${TH} text-left text-ink-2`}>Year</th>
                    <th className={`${TH} text-right text-ink-2`}>Total balance</th>
                    <th className={`${TH} text-right text-ink-2`}>Contributions</th>
                    <th className={`${TH} text-right text-ink-2`}>Investment growth</th>
                  </tr>
                </thead>
                <tbody className={TBODY}>
                  {result.yearlyBalances.map((yearData, index) => {
                    const { contributions, growth } = flows[index];
                    return (
                      <tr key={yearData.age} className={ROW}>
                        <td className={TD_AGE}>{yearData.age}</td>
                        <td className={`${TD} text-left text-ink-2`}>{yearData.year}</td>
                        <td className={`${TD} text-right text-ink`}>{formatCurrency(yearData.totalBalance)}</td>
                        <td className={`${TD} text-right text-ink-2`}>
                          {formatCurrency(contributions)}
                        </td>
                        <td
                          className={`${TD} text-right ${
                            growth === null ? 'text-ink-3' : growth >= 0 ? 'text-good' : 'text-bad'
                          }`}
                        >
                          {growth === null ? '–' : (growth >= 0 ? '+' : '') + formatCurrency(growth)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="text-caption text-ink-2 mt-2 max-w-[72ch]">
                Contributions and investment growth are for the year starting at each age; with
                the balance, they make the next row’s balance.
              </p>
            </>
          )}

          {viewMode === 'balances' && (
            <table className={TABLE}>
              <thead>
                <tr>
                  <th className={TH_AGE}>Age</th>
                  {accounts.map(acc => (
                    <th key={acc.id} className={`${TH} text-right ${getColorClass(acc.type)}`}>
                      {acc.name}
                    </th>
                  ))}
                  <th className={`${TH} text-right text-ink-2`}>Total</th>
                </tr>
              </thead>
              <tbody className={TBODY}>
                {result.yearlyBalances.map((yearData) => (
                  <tr key={yearData.age} className={ROW}>
                    <td className={TD_AGE}>{yearData.age}</td>
                    {accounts.map(acc => (
                      <td key={acc.id} className={`${TD} text-right text-ink-2`}>
                        {formatCurrency(yearData.balances[acc.id] || 0)}
                      </td>
                    ))}
                    <td className={`${TD} text-right text-ink`}>
                      {formatCurrency(yearData.totalBalance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {viewMode === 'contributions' && (
            <table className={TABLE}>
              <thead>
                <tr>
                  <th className={TH_AGE}>Age</th>
                  {accounts.map(acc => (
                    <th key={acc.id} className={`${TH} text-right ${getColorClass(acc.type)}`}>
                      {acc.name}
                      {hasEmployer(acc) ? ' (+employer)' : ''}
                    </th>
                  ))}
                  <th className={`${TH} text-right text-ink-2`}>Total</th>
                </tr>
              </thead>
              <tbody className={TBODY}>
                {result.yearlyBalances.map((yearData) => {
                  let totalContrib = 0;
                  return (
                    <tr key={yearData.age} className={ROW}>
                      <td className={TD_AGE}>{yearData.age}</td>
                      {accounts.map(acc => {
                        const contrib = yearData.contributions[acc.id] || 0;
                        const match = yearData.employerContributions[acc.id] || 0;
                        totalContrib += contrib + match;
                        return (
                          <td key={acc.id} className={`${TD} text-right text-ink-2`}>
                            {formatCurrency(contrib)}
                            {match > 0 && (
                              <span className="text-good text-caption ml-1">
                                +{formatCurrency(match)}
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td className={`${TD} text-right text-ink`}>
                        {formatCurrency(totalContrib)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className={TF_LABEL}>Lifetime total</td>
                  {accounts.map(acc => {
                    const lifetimeContrib = result.yearlyBalances.reduce((sum, year) => {
                      const contrib = year.contributions[acc.id] || 0;
                      const match = year.employerContributions[acc.id] || 0;
                      return sum + contrib + match;
                    }, 0);
                    return (
                      <td key={acc.id} className={`${TF} text-right text-ink`}>
                        {formatCurrency(lifetimeContrib)}
                      </td>
                    );
                  })}
                  <td className={`${TF} text-right text-ink`}>
                    {formatCurrency(
                      result.yearlyBalances.reduce((sum, year) => {
                        return sum + accounts.reduce((accSum, acc) => {
                          const contrib = year.contributions[acc.id] || 0;
                          const match = year.employerContributions[acc.id] || 0;
                          return accSum + contrib + match;
                        }, 0);
                      }, 0)
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>

        {/* Legend */}
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-ui text-ink-2">
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-pretax" aria-hidden="true"></span>
            <span>Pre-tax</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-roth" aria-hidden="true"></span>
            <span>Roth</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-taxable" aria-hidden="true"></span>
            <span>Taxable</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-hsa" aria-hidden="true"></span>
            <span>HSA</span>
          </div>
        </div>
      </Collapse>
    </Figure>
  );
}
