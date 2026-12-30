import {
  Account,
  AccumulationResult,
  Assumptions,
  IncomeStream,
  Profile,
  RetirementResult,
} from '../types';
import { getCountryConfig, type CountryCode } from '../countries';
import { TAX_DATA_YEAR } from '../utils/constants';
import { activeSpendingSteps } from '../utils/spending';
import { effectiveRetirementAge } from '../utils/projections';
import {
  buildAccountsTable,
  buildAccumulationTable,
  buildExportMeta,
  buildIncomeStreamsTable,
  buildWithdrawalTable,
  formatCell,
  returnScenarioNote,
} from '../utils/export';
import type { ExportTable } from '../utils/export';
import { SummaryCards } from './SummaryCards';
import { PlanFixes } from './PlanFixes';
import type { PlanFixes as PlanFixesResult } from '../utils/planFixes';
import { MethodologyPanel } from './MethodologyPanel';
import { ChartAccumulation } from './ChartAccumulation';
import { ChartComposition } from './ChartComposition';
import { ChartDrawdown } from './ChartDrawdown';
import { ChartIncome } from './ChartIncome';
import { ChartTax } from './ChartTax';
import { accumulationInTodaysDollars, retirementInTodaysDollars } from '../utils/todaysDollars';

interface PrintReportProps {
  accounts: Account[];
  profile: Profile;
  assumptions: Assumptions;
  incomeStreams: IncomeStream[];
  accumulation: AccumulationResult;
  retirement: RetirementResult;
  requiredPortfolio: number | null;
  planFixes: PlanFixesResult | null;
  country: CountryCode;
  planName: string;
  generatedAt: Date;
}

function PrintTable({ table }: { table: ExportTable }) {
  const { currency } = table.meta;
  // The widest tables (income and spending with its reinvested column) are
  // set a little tighter, or they run past the 720px page.
  const dense = table.columns.length > 11;
  const pad = dense ? 'px-0.5' : 'px-1';

  return (
    <div className="print-block mb-6">
      <h3 className="text-lg font-semibold tracking-tight text-gray-900 mb-2">{table.title}</h3>
      <table className={`w-full ${dense ? 'text-[9px]' : 'text-[10px]'} border-collapse`}>
        <thead>
          <tr className="border-b-2 border-gray-400">
            {table.columns.map(column => (
              <th
                key={column.key}
                className={`py-1 ${pad} font-semibold text-gray-800 ${
                  column.type === 'text' ? 'text-left' : 'text-right'
                }`}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, index) => (
            <tr key={index} className="border-b border-gray-200">
              {table.columns.map(column => (
                <td
                  key={column.key}
                  className={`py-0.5 ${pad} text-gray-700 ${
                    column.type === 'text' ? 'text-left' : 'text-right num'
                  }`}
                >
                  {formatCell(row[column.key], column.type, currency)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {table.footer && (
          <tfoot>
            <tr className="border-t-2 border-gray-400 font-semibold">
              {table.columns.map(column => (
                <td
                  key={column.key}
                  className={`py-1 ${pad} text-gray-900 ${
                    column.type === 'text' ? 'text-left' : 'text-right num'
                  }`}
                >
                  {formatCell(table.footer![column.key], column.type, currency)}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="print-section">
      <h2 className="text-xl font-semibold tracking-tight text-gray-900 border-b-2 border-gray-800 pb-1 mb-4">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-1 border-b border-gray-200 text-sm">
      <span className="text-gray-600">{label}</span>
      <span className="num text-gray-900">{value}</span>
    </div>
  );
}

export function PrintReport({
  accounts,
  profile,
  assumptions,
  incomeStreams,
  accumulation,
  retirement,
  requiredPortfolio,
  planFixes,
  country,
  planName,
  generatedAt,
}: PrintReportProps) {
  const meta = buildExportMeta(profile, assumptions, country, generatedAt);
  // An already-retired plan starts drawing today, as the engine does.
  const retireAge = effectiveRetirementAge(profile);
  const accumulationToday = accumulationInTodaysDollars(accumulation, profile, assumptions.inflationRate);
  const retirementToday = retirementInTodaysDollars(retirement, profile, assumptions.inflationRate);
  const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
  const scenarioNote = returnScenarioNote(assumptions);
  const provinceName =
    getCountryConfig(country).getRegions().find(region => region.code === profile.region)?.name ??
    profile.region;

  const dateLabel = generatedAt.toLocaleDateString(country === 'CA' ? 'en-CA' : 'en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return (
    // Charts measure their container, so the report is laid out at a fixed
    // 720px (7.5in at 96dpi) both off-screen and on paper.
    <div className="print-report bg-white text-gray-900">
      {/* Cover */}
      <header className="print-block mb-8">
        <h1 className="text-3xl font-semibold tracking-tight text-gray-900 [overflow-wrap:anywhere]">{planName}</h1>
        <p className="text-sm text-gray-600 mt-1">
          Retirement plan · Generated {dateLabel} · {country === 'CA' ? 'Canada' : 'United States'} ·{' '}
          {meta.currency}
        </p>
        <p className="text-xs text-gray-500 mt-4 border border-gray-300 rounded p-3 leading-relaxed">
          <strong>The summary and charts are in today&rsquo;s dollars.</strong> The
          year-by-year tables are in nominal (future) dollars, except columns labelled
          &ldquo;real&rdquo;: they include {percent(assumptions.inflationRate)} annual inflation,
          so later years look larger than their purchasing power. Taxes start from {TAX_DATA_YEAR} brackets and
          deductions, which rise with inflation each year as they do under current law
          {country === 'US' && (
            <> (the thresholds for taxing Social Security are frozen by law and stay fixed)</>
          )}
          . This report provides estimates only — consult a financial advisor for
          personalized advice.
        </p>
      </header>

      <Section title="Plan inputs">
        <div className="grid grid-cols-2 gap-x-8 mb-6">
          <div>
            <h3 className="text-sm font-semibold text-gray-800 mb-1">Profile</h3>
            <Field label="Current age" value={String(profile.currentAge)} />
            <Field label="Retirement age" value={String(profile.retirementAge)} />
            <Field label="Life expectancy" value={String(profile.lifeExpectancy)} />
            {/* US state tax is a flat rate the user enters; `region` is an
                unused default there, so print the rate the engine applies.
                Filing status is US only (a Canadian plan may still carry the
                old US default). */}
            {country === 'CA' ? (
              <>
                <Field label="Province" value={provinceName} />
                {profile.incomeSplitting && (
                  <Field label="Taxed as" value="A couple, splitting income" />
                )}
              </>
            ) : (
              <>
                <Field label="State tax rate" value={percent(profile.stateTaxRate ?? 0)} />
                {profile.filingStatus && (
                  <Field
                    label="Filing status"
                    value={
                      profile.filingStatus === 'married_filing_jointly'
                        ? 'Married filing jointly'
                        : 'Single'
                    }
                  />
                )}
              </>
            )}
          </div>
          <div>
            <h3 className="text-sm font-semibold text-gray-800 mb-1">Assumptions</h3>
            <Field label="Inflation" value={percent(assumptions.inflationRate)} />
            {assumptions.spendingMode === 'amount' ? (
              <Field
                label="Spending (today’s $, after tax)"
                value={[
                  formatCell(assumptions.annualSpending ?? 0, 'currency', meta.currency),
                  ...activeSpendingSteps(assumptions, profile.retirementAge)
                    .map(
                      step =>
                        `${formatCell(step.annualSpending, 'currency', meta.currency)} from ${step.fromAge}`
                    ),
                ].join(', ')}
              />
            ) : (
              <Field
                label="Safe withdrawal rate"
                value={percent(assumptions.safeWithdrawalRate)}
              />
            )}
            <Field
              label="Retirement return"
              value={percent(assumptions.retirementReturnRate)}
            />
          </div>
        </div>
        {scenarioNote && (
          <p className="text-sm text-gray-700 mb-6">
            <span className="font-semibold">Return scenario:</span> {scenarioNote}.
          </p>
        )}

        <PrintTable table={buildAccountsTable(accounts, meta, accumulation)} />
        {incomeStreams.length > 0 && (
          <PrintTable table={buildIncomeStreamsTable(incomeStreams, meta)} />
        )}
      </Section>

      <Section title="Summary">
        <div className="print-summary">
          <SummaryCards
            accounts={accounts}
            profile={profile}
            assumptions={assumptions}
            incomeStreams={incomeStreams}
            accumulationResult={accumulation}
            retirementResult={retirement}
            requiredPortfolio={requiredPortfolio}
          />
        </div>
        {planFixes && (
          <div className="print-block mt-6">
            <PlanFixes fixes={planFixes} profile={profile} assumptions={assumptions} country={country} />
          </div>
        )}
        <div className="print-block mt-6">
          <h3 className="text-lg font-semibold tracking-tight text-gray-900 mb-2">
            {retireAge > profile.currentAge ? 'Portfolio composition at retirement' : 'Portfolio composition today'}
          </h3>
          <ChartComposition accounts={accounts} result={accumulationToday} animate={false} />
        </div>
      </Section>

      <Section title="Accumulation phase">
        <div className="print-block mb-6">
          <h3 className="text-lg font-semibold tracking-tight text-gray-900 mb-2">
            {retireAge > profile.currentAge
              ? `Account growth (age ${profile.currentAge} to ${retireAge})`
              : `Account balances today (age ${profile.currentAge})`}
          </h3>
          {/* Already retired: a single year, which the table below gives. */}
          {retireAge > profile.currentAge && (
            <ChartAccumulation accounts={accounts} result={accumulationToday} animate={false} />
          )}
        </div>
        <PrintTable table={buildAccumulationTable('summary', accounts, accumulation, meta)} />
      </Section>

      <Section title="Retirement phase">
        <div className="print-block mb-6">
          <h3 className="text-lg font-semibold tracking-tight text-gray-900 mb-2">
            Portfolio drawdown (age {retireAge} to {profile.lifeExpectancy})
          </h3>
          <ChartDrawdown accounts={accounts} result={retirementToday} animate={false} />
        </div>
        <div className="print-block mb-6">
          <h3 className="text-lg font-semibold tracking-tight text-gray-900 mb-2">
            Annual retirement income
          </h3>
          <ChartIncome result={retirementToday} incomeStreams={incomeStreams} animate={false} />
        </div>
        <PrintTable
          table={buildWithdrawalTable('income', accounts, retirement, incomeStreams, meta)}
        />
      </Section>

      <Section title="Taxes">
        <div className="print-block mb-6">
          <h3 className="text-lg font-semibold tracking-tight text-gray-900 mb-2">Tax burden over time</h3>
          <ChartTax result={retirementToday} animate={false} />
        </div>
        <PrintTable
          table={buildWithdrawalTable('taxes', accounts, retirement, incomeStreams, meta)}
        />
      </Section>

      <Section title="Methodology">
        <MethodologyPanel profile={profile} assumptions={assumptions} />
      </Section>
    </div>
  );
}
