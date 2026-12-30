import { ReactNode } from 'react';
import { Profile, Assumptions } from '../types';
import { useCountry } from '../contexts/CountryContext';
import {
  TAX_DATA_YEAR,
  TAX_BRACKETS_MFJ,
  TAX_BRACKETS_SINGLE,
  STANDARD_DEDUCTION_MFJ,
  STANDARD_DEDUCTION_SINGLE,
  CAPITAL_GAINS_BRACKETS_MFJ,
  CAPITAL_GAINS_BRACKETS_SINGLE,
  RMD_TABLE,
  SHORTFALL_TOLERANCE,
  getRMDStartAge,
} from '../utils/constants';
import {
  ADDITIONAL_STANDARD_DEDUCTION_MARRIED,
  ADDITIONAL_STANDARD_DEDUCTION_SINGLE,
  NIIT_RATE,
  NIIT_THRESHOLDS,
  SENIOR_AGE,
  SENIOR_DEDUCTION,
} from '../countries/usa/constants';
import { birthYearFromAge } from '../utils/withdrawalDefaults';
import { effectiveRetirementAge } from '../utils/projections';
import { getAdditionalStandardDeduction, getLowBracketFillTarget } from '../countries/usa/taxes';
import { DEFAULT_MARKET_SWINGS, MARKET_SWINGS, SIMULATION_COUNT } from '../utils/riskModel';
import { activeSpendingSteps, spendsAmount } from '../utils/spending';
import { RETURN_SCENARIO_LABELS, describeAdjustment } from '../utils/returnScenarios';
import {
  TAX_DATA_YEAR as CA_TAX_DATA_YEAR,
  FEDERAL_TAX_BRACKETS as CA_FEDERAL_BRACKETS,
  FEDERAL_BASIC_PERSONAL_AMOUNT as CA_BASIC_PERSONAL,
  PROVINCIAL_TAX_BRACKETS,
  PROVINCIAL_BASIC_PERSONAL_AMOUNTS,
  PROVINCIAL_INDEXATION,
  PROVINCIAL_FIXED_THRESHOLDS,
  QUEBEC_ABATEMENT_RATE,
  ONTARIO_SURTAX,
  ONTARIO_HEALTH_PREMIUM,
  RRIF_MINIMUM_TABLE,
  RRIF_START_AGE,
  RRIF_FIRST_MINIMUM_AGE,
  CPP_MAX_MONTHLY,
  CPP_START_AGE_MIN,
  CPP_START_AGE_MAX,
  CPP_START_AGE_DEFAULT,
  CPP_EARLY_REDUCTION_RATE,
  CPP_LATE_INCREASE_RATE,
  OAS_MAX_MONTHLY,
  OAS_START_AGE_MIN,
  OAS_START_AGE_MAX,
  OAS_DEFERRAL_INCREASE_RATE,
  OAS_AGE_75_INCREASE_AGE,
  OAS_AGE_75_INCREASE_RATE,
  OAS_CLAWBACK_THRESHOLD,
  OAS_CLAWBACK_RATE,
  CAPITAL_GAINS_INCLUSION_RATE_DEFAULT,
  CANADIAN_PROVINCES,
  AGE_AMOUNT_REDUCTION_RATE,
  FEDERAL_SENIOR_CREDITS,
  PROVINCIAL_SENIOR_CREDITS,
  QUEBEC_SENIOR_CREDITS,
  SENIOR_CREDIT_AGE,
} from '../countries/canada/constants';

interface MethodologyPanelProps {
  profile: Profile;
  assumptions: Assumptions;
}

function formatCurrency(value: number, currency: string = 'USD'): string {
  return new Intl.NumberFormat(currency === 'CAD' ? 'en-CA' : 'en-US', {
    style: 'currency',
    currency: currency,
    maximumFractionDigits: 0,
  }).format(value);
}

function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

/** A rate with only the decimals it needs: 3.8%, 10%, 0.6%. */
function formatRate(value: number): string {
  return `${Number((value * 100).toFixed(2))}%`;
}

function formatBracketRange(min: number, max: number, currency: string = 'USD'): string {
  return max === Infinity
    ? `${formatCurrency(min, currency)} and above`
    : `${formatCurrency(min, currency)} – ${formatCurrency(max, currency)}`;
}

/* ---------------------------------------------------------------------------
   Layout pieces. The methodology is long-form reading, so it is set directly
   on the page like a paper: formulas on a recessed well and booktabs-style
   tables.
--------------------------------------------------------------------------- */

function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-4 type-title text-ink">{title}</h3>
      {children}
    </section>
  );
}

function Subsection({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="break-inside-avoid">
      <h4 className="mb-2 type-heading">{title}</h4>
      {children}
    </div>
  );
}

/** A word equation, set like display math. */
function Formula({ children }: { children: ReactNode }) {
  return (
    <p className="num rounded-xl bg-well px-4 py-3 text-sm font-medium leading-relaxed text-ink">{children}</p>
  );
}

function Assumption({ label, value, numeric = true }: { label: string; value: string; numeric?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt>{label}</dt>
      <dd className={`text-right text-ink ${numeric ? 'num' : ''}`}>{value}</dd>
    </div>
  );
}

const STEP_TONES = {
  pretax: 'bg-pretax/15 text-pretax',
  roth: 'bg-roth/15 text-roth',
  taxable: 'bg-taxable/15 text-taxable',
  hsa: 'bg-hsa/15 text-hsa',
  neutral: 'bg-well text-ink-2',
  bad: 'bg-bad/15 text-bad',
} as const;

function Step({
  n,
  tone,
  title,
  children,
}: {
  n: number;
  tone: keyof typeof STEP_TONES;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3.5 break-inside-avoid">
      <span
        className={`num mt-px grid h-6 w-6 shrink-0 place-items-center rounded-full text-caption font-semibold ${STEP_TONES[tone]}`}
      >
        {n}
      </span>
      <div>
        <strong className="font-semibold text-ink">{title}</strong>
        <p className="mt-0.5">{children}</p>
      </div>
    </li>
  );
}

interface Column {
  label: string;
  align?: 'left' | 'right';
}

const CELL = 'px-3 py-2 whitespace-nowrap first:pl-0 last:pr-0';
const ROW = 'border-b border-hair last:border-b-0';
/** Row label (income range, age): figures, left-aligned. */
const STUB = `${CELL} num text-left text-ink`;
/** Data figure: right-aligned so the digits line up. */
const FIGURE = `${CELL} num text-right text-ink`;

/** LaTeX booktabs: heavy top and bottom rules, a light rule under the header, no verticals. */
function BooktabsTable({ columns, children }: { columns: Column[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-y-[1.5px] border-rule">
        <thead>
          <tr className="border-b border-hair-strong">
            {columns.map(column => (
              <th
                key={column.label}
                scope="col"
                className={`${CELL} text-caption font-medium text-ink-2 ${
                  column.align === 'right' ? 'text-right' : 'text-left'
                }`}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function TableNote({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-ui text-ink-2">{children}</p>;
}

const WarningIcon = () => (
  <svg className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.8}
      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
    />
  </svg>
);

const BULLETS = 'list-disc space-y-1.5 pl-5 marker:text-ink-3';

export function MethodologyPanel({ profile, assumptions }: MethodologyPanelProps) {
  const { country } = useCountry();
  const isCanada = country === 'CA';
  const currency = isCanada ? 'CAD' : 'USD';

  // US-specific values
  const isMarried = profile.filingStatus === 'married_filing_jointly';
  // SECURE 2.0: RMDs start at 73 for those born before 1960, 75 otherwise
  // Birth year is estimated from today's age, so it can be a year off.
  const estimatedBirthYear = birthYearFromAge(profile.currentAge);
  const rmdStartAge = getRMDStartAge(estimatedBirthYear);
  // An already-retired plan starts withdrawing today.
  const retirementAge = effectiveRetirementAge(profile);
  const taxBrackets = isMarried ? TAX_BRACKETS_MFJ : TAX_BRACKETS_SINGLE;
  const standardDeduction = isMarried ? STANDARD_DEDUCTION_MFJ : STANDARD_DEDUCTION_SINGLE;
  const capitalGainsBrackets = isMarried ? CAPITAL_GAINS_BRACKETS_MFJ : CAPITAL_GAINS_BRACKETS_SINGLE;

  // Canada-specific values
  const province = profile.region || 'ON';
  const provinceName = CANADIAN_PROVINCES.find(p => p.code === province)?.name || province;
  const provincialBrackets = PROVINCIAL_TAX_BRACKETS[province] || PROVINCIAL_TAX_BRACKETS['ON'];
  const seniorCredits = PROVINCIAL_SENIOR_CREDITS[province] ?? PROVINCIAL_SENIOR_CREDITS.ON;
  const provincialBasicAmount = PROVINCIAL_BASIC_PERSONAL_AMOUNTS[province] || PROVINCIAL_BASIC_PERSONAL_AMOUNTS['ON'];
  // Low-bracket fill target: top of the first federal bracket (the basic
  // personal amount is a credit, so it does not extend the bracket)
  const caBracketFillTarget = CA_FEDERAL_BRACKETS[0].max;
  const caLowestFederalRate = CA_FEDERAL_BRACKETS[0].rate;
  const provinceIndexed = PROVINCIAL_INDEXATION[province] !== 'none';
  const provinceFixedThresholds = PROVINCIAL_FIXED_THRESHOLDS[province] ?? [];
  const niitThreshold = isMarried ? NIIT_THRESHOLDS.married_filing_jointly : NIIT_THRESHOLDS.single;

  const filingStatusLabel = isMarried ? 'married filing jointly' : 'single';

  return (
    <div className="max-w-[68ch] space-y-12 text-body text-ink-2">
      {/* Overview */}
      <section>
        <div className="mb-4">
          <h3 className="type-title text-ink">How this calculator works</h3>
          <p className="mt-1 type-label">{isCanada ? 'Canada' : 'United States'}</p>
        </div>
        <p>This calculator projects your retirement finances in two phases:</p>
        <ol className="mt-3 list-decimal space-y-2 pl-5 marker:text-ink-2">
          <li className="pl-1">
            <strong className="font-semibold text-ink">Accumulation phase</strong>
            {retirementAge > profile.currentAge ? (
              <>
                {' '}(age {profile.currentAge} to {retirementAge}): Projects account growth using compound interest,
                annual contributions, contribution growth, and employer contributions.
              </>
            ) : (
              <>
                : None.{' '}
                {profile.retirementAge < profile.currentAge
                  ? `You retired at ${profile.retirementAge}, so the plan starts from today’s balances.`
                  : 'You retire this year, so the plan starts from today’s balances.'}
              </>
            )}
          </li>
          <li className="pl-1">
            <strong className="font-semibold text-ink">Withdrawal phase</strong> (age {retirementAge} to{' '}
            {profile.lifeExpectancy}): Simulates the withdrawals that meet your spending each year, drawing from
            your accounts in a fixed, tax-aware order, and the tax they cause.
          </li>
        </ol>
        {isCanada && (
          <p className="mt-4 border-l-2 border-hair-strong pl-4">
            <strong className="font-semibold text-ink">Canada mode:</strong> Uses Canadian tax brackets, RRIF
            minimums, and CPP/OAS benefits. Provincial taxes are calculated for {provinceName}.
          </p>
        )}
      </section>

      {/* Your current assumptions */}
      <Section title="Your current assumptions">
        {/* One column: the reading measure is too narrow for two side by side
            without wrapping values like "Married filing jointly". */}
        <div className="grid grid-cols-1 gap-y-6">
          <div>
            <h4 className="mb-1 type-heading">Economic</h4>
            <dl className="divide-y divide-hair">
              <Assumption label="Inflation rate" value={formatPercent(assumptions.inflationRate)} />
              {spendsAmount(assumptions) ? (
                <Assumption
                  label="Spending (today’s $, after tax)"
                  value={[
                    formatCurrency(assumptions.annualSpending ?? 0),
                    ...activeSpendingSteps(assumptions, profile.retirementAge).map(
                      step => `${formatCurrency(step.annualSpending)} from ${step.fromAge}`
                    ),
                  ].join(', ')}
                />
              ) : (
                <Assumption label="Safe withdrawal rate" value={formatPercent(assumptions.safeWithdrawalRate)} />
              )}
              <Assumption label="Return in retirement" value={formatPercent(assumptions.retirementReturnRate)} />
              {assumptions.appliedReturnScenario && (
                <Assumption
                  label="Return scenario"
                  value={`${RETURN_SCENARIO_LABELS[assumptions.appliedReturnScenario.scenario]}: ${describeAdjustment(assumptions.appliedReturnScenario.adjustment).toLowerCase()}`}
                />
              )}
            </dl>
          </div>
          <div>
            <h4 className="mb-1 type-heading">Tax & personal</h4>
            <dl className="divide-y divide-hair">
              {!isCanada && (
                <Assumption
                  label="Filing status"
                  value={isMarried ? 'Married filing jointly' : 'Single'}
                  numeric={false}
                />
              )}
              {isCanada ? (
                <>
                  <Assumption label="Province" value={provinceName} numeric={false} />
                  <Assumption label="Federal basic personal amount" value={formatCurrency(CA_BASIC_PERSONAL, currency)} />
                  <Assumption
                    label="Provincial basic personal amount"
                    value={formatCurrency(provincialBasicAmount, currency)}
                  />
                </>
              ) : (
                <>
                  <Assumption label="State tax rate" value={formatPercent(profile.stateTaxRate || 0)} />
                  <Assumption label="Standard deduction" value={formatCurrency(standardDeduction)} />
                </>
              )}
            </dl>
          </div>
        </div>
      </Section>

      {/* Accumulation phase formulas */}
      <Section title="Accumulation phase formulas">
        <div className="space-y-8">
          <Subsection title="Annual balance growth">
            <Formula>
              New balance = (previous balance × (1 + return rate)) + your contribution + employer contribution
            </Formula>
            <p className="mt-2.5">
              Each year, your existing balance grows by the return rate, then contributions are added.
            </p>
          </Subsection>

          <Subsection title={`Employer contributions (${isCanada ? 'employer RRSP' : '401(k)'} only)`}>
            <Formula>Employer contribution = salary × flat % + Σ tiers (match % × your contributions in the tier)</Formula>
            <p className="mt-2.5">
              With a salary entered, the employer formula has a flat share of pay, paid whether or not you
              contribute, plus a match in tiers. Each tier matches its rate on the slice of your contributions
              between the previous tier's limit and its own, measured as a share of pay: “100% up to 3%, then 50%
              up to 5%” matches the first 3% of pay fully and the next 2% at half. An optional dollar cap limits
              the match. Without a salary, the match is a share of your contribution up to a dollar limit:
            </p>
            <Formula>Match = min(contribution × match %, match limit)</Formula>
            <p className="mt-2.5">
              Employer money goes into the same account as your contributions and is taxed like it, except on a
              Roth 401(k): there it goes into a separate pre-tax balance (shown as “employer (pre-tax)”), taxed on
              withdrawal and subject to required minimum distributions (RMDs), as in most plans, unless you choose
              Roth employer contributions.
            </p>
          </Subsection>

          <Subsection title="Contribution growth">
            <Formula>Next year's contribution = this year's contribution × (1 + growth rate)</Formula>
            <p className="mt-2.5">
              A contribution entered in dollars grows at its own rate. One entered as a share of pay is that share
              of each year's salary, which grows by your raise each year.
            </p>
          </Subsection>

          {!isCanada && (
            <Subsection title="Contribution limits">
              <p>
                Each working year is checked against the {TAX_DATA_YEAR} IRS limits, indexed from {TAX_DATA_YEAR} to
                that year with your inflation assumption:
                401(k) deferrals across all your 401(k)s, total 401(k) additions from you and your employer, IRA
                contributions across all your IRAs, and HSA contributions for your coverage, with catch-ups from
                age 50 (higher at 60–63 for 401(k)s) and from 55 for HSAs. Contributions over a limit are flagged
                under Investment accounts but still projected as entered. Limits are per person: accounts marked
                as your spouse's (Whose account, on the account) are checked against their own limits, apart from
                yours. An HSA on family coverage is the exception, where both spouses' HSAs share the one family
                limit. Catch-up ages use your age for both of you.
              </p>
            </Subsection>
          )}

          <Subsection title="Couples">
            <p>
              The plan is one household on one timeline, told in your age. A spouse's accounts are added like any
              others, with a few settings on the account for where they differ. A workplace account can have
              its own salary and raise, so its share-of-pay contribution and employer contributions use your
              spouse's pay instead of yours. Under Advanced, any account can stop taking contributions at an age
              before retirement, for a spouse who stops working first; the age is yours in that year, and it shows
              on the timeline.
              {isCanada
                ? ' Tax can be worked out for a couple rather than one person, as described under Tax calculations. With tax worked out for a couple, an account can be marked as your spouse’s: the account form then describes its contribution, pay and employer as theirs. That changes no figures, since contribution room is not checked and tax is split evenly. Its withdrawals and RRIF minimums still follow your age.'
                : ' And an account can be marked as your spouse’s: the account form then describes its contribution, pay and employer as theirs, and its limits are checked against theirs. Its withdrawals still follow your age. Tax follows your filing status.'}
            </p>
          </Subsection>
        </div>
      </Section>

      {/* Withdrawal strategy */}
      <Section title="Tax-aware withdrawal order">
        <p>
          Each year the calculator draws from your accounts in the fixed order below. It is a common rule of thumb
          for keeping taxes down, not an optimized plan: it does not search for the order or amounts that would
          make lifetime taxes smallest.
        </p>

        {isCanada ? (
          // Canadian withdrawal order
          <ol className="mt-5 space-y-4">
            <Step n={1} tone="pretax" title="RRIF minimum withdrawals">
              RRSPs, employer RRSPs, FHSAs and LIRAs are modeled as converting to a RRIF (or LIF) in the year you
              turn {RRIF_START_AGE}, so their first minimum is at {RRIF_FIRST_MINIMUM_AGE}. An account entered as a
              RRIF or LIF is already one and owes a minimum every year. Each minimum is a share of the account's
              balance set by CRA tables (see below).
            </Step>
            <Step n={2} tone="pretax" title="Fill the first federal bracket">
              Further withdrawals from registered accounts (RRSP, RRIF, LIRA, LIF, FHSA) until taxable income
              reaches {formatCurrency(caBracketFillTarget, currency)}, the top of the{' '}
              {formatPercent(caLowestFederalRate)} bracket in {CA_TAX_DATA_YEAR} dollars, indexed to each year with
              your inflation assumption{profile.incomeSplitting ? ', and twice that for a couple taxed together' : ''}.
              CPP, OAS and taxable income streams count toward it. The basic personal amount is a tax credit
              rather than a deduction, so it does not extend the bracket. It only draws what the year's spending
              still needs: only RRIF minimums take out more than spending.
            </Step>
            <Step n={3} tone="roth" title="TFSA accounts">
              Tax-free withdrawals for remaining spending needs.
            </Step>
            <Step n={4} tone="taxable" title="Non-registered accounts">
              Only the gains portion is taxed, at a {formatPercent(CAPITAL_GAINS_INCLUSION_RATE_DEFAULT)} inclusion
              rate.
            </Step>
            <Step n={5} tone="neutral" title="More from registered accounts">
              If more is needed, further withdrawals from registered accounts, taxed at higher brackets.
            </Step>
            <Step n={6} tone="bad" title="Early access (fallback)">
              If every account you can draw from is empty and spending is still short, the calculator draws from
              accounts before the withdrawal start age you set: TFSAs first, then non-registered, then registered
              accounts. Canada has no early-withdrawal penalty; withholding tax is not modeled.
            </Step>
          </ol>
        ) : (
          // US withdrawal order
          <ol className="mt-5 space-y-4">
            <Step n={1} tone="pretax" title="Required minimum distributions (RMDs)">
              From age {rmdStartAge}, pre-tax accounts must pay out RMDs based on the IRS life expectancy table.
              Under SECURE 2.0 they start at 73 if you were born before 1960 and at 75 if born in 1960 or later.
              Your birth year is estimated from your current age ({estimatedBirthYear}) and can be a year off, so
              if you were born in 1959 or 1960, check which applies.
            </Step>
            <Step n={2} tone="pretax" title="Fill the 12% bracket">
              Further pre-tax withdrawals until ordinary income reaches{' '}
              {formatCurrency(getLowBracketFillTarget(profile.filingStatus))}, the standard deduction plus the top of
              the 12% bracket in {TAX_DATA_YEAR} dollars, indexed to each year with your inflation assumption. From{' '}
              {SENIOR_AGE} it is{' '}
              {formatCurrency(getAdditionalStandardDeduction(profile.filingStatus, SENIOR_AGE))} higher, for the
              additional standard deduction.
              Social Security counts toward it at its 85% maximum taxable share, as an estimate, along with taxable
              income streams. It only draws what the year's spending still needs: only RMDs take out more than
              spending, and there are no Roth conversions.
            </Step>
            <Step n={3} tone="roth" title="Roth accounts">
              Tax-free withdrawals for remaining spending needs.
            </Step>
            <Step n={4} tone="taxable" title="Taxable accounts">
              Only the gains portion is taxed, at capital gains rates (often 0% or 15%).
            </Step>
            <Step n={5} tone="hsa" title="HSA accounts">
              Used last; treated as tax-free, as if spent on qualified medical expenses.
            </Step>
            <Step n={6} tone="neutral" title="More from pre-tax accounts">
              If more is needed, further pre-tax withdrawals, taxed at higher brackets.
            </Step>
            <Step n={7} tone="bad" title="Early access (fallback)">
              If every account you can draw from is empty and spending is still short, the calculator draws from
              accounts before the withdrawal start age you set. Accounts without a penalty go first (Roth, taxable,
              HSA, then pre-tax accounts from age 59½); pre-tax accounts before 59½ go last, with the 10%
              early-withdrawal penalty.
            </Step>
          </ol>
        )}

        <div className="mt-8">
          <Subsection title="Retirement spending">
            <p>There are two ways to set it, under Economic assumptions:</p>
            <ul className={`${BULLETS} mt-2`}>
              <li>
                <span className="font-medium text-ink">A % of the portfolio:</span> the first year's spending is
                the portfolio at retirement × the safe withdrawal rate, then it rises with inflation. It is your
                total spending before tax: income streams and {isCanada ? 'CPP and OAS' : 'benefits'} count toward
                it, the portfolio covers the rest, and taxes come out of it. The summary shows what the first year
                leaves after tax.
              </li>
              <li>
                <span className="font-medium text-ink">An amount I’ll spend:</span> what you spend after tax, in
                today's dollars, rising with inflation and changing at the ages you set after retirement (a change
                dated at or before your retirement age is ignored). Each year's withdrawal covers the spending plus
                the year's tax, found by repeating the year with the tax added until it settles.
              </li>
            </ul>
            {spendsAmount(assumptions) ? (
              <Formula>
                Withdrawal = spending × inflation factor + the year's total tax (including tax on income streams and
                benefits, and any early-withdrawal penalties) − income streams and benefits
              </Formula>
            ) : (
              <div className="space-y-2">
                <Formula>Spending = portfolio at retirement × {formatPercent(assumptions.safeWithdrawalRate)}</Formula>
                <Formula>Withdrawals = spending − income streams and benefits</Formula>
              </div>
            )}
            <p className="mt-2.5">
              Within each year of retirement the withdrawals come out first; what is left then grows at the return
              in retirement ({formatPercent(assumptions.retirementReturnRate)}), the same for every account.
              The part of {isCanada ? 'RRIF minimums' : 'RMDs'} beyond the year's spending is reinvested, after
              tax, in your first {isCanada ? 'non-registered' : 'taxable'} account, or in one opened for it if you
              have none. The portfolio runs out in the first year it falls short of spending by more than{' '}
              {formatCurrency(SHORTFALL_TOLERANCE, currency)}.
            </p>
            <p className="mt-2.5">
              The calculations run in the future dollars of each year. The summary, the charts and plan comparisons
              divide each year's amounts by the inflation since today, so they read in today's dollars; the
              year-by-year tables and CSV files keep the future dollars.
            </p>
            <p className="mt-2.5">
              With an amount, the summary also shows the portfolio needed: the smallest portfolio, with the same
              mix of accounts, that covers every year to life expectancy. It is found by rerunning the retirement
              simulation at larger and smaller portfolios.
            </p>
            <p className="mt-2.5">
              The summary also works out what would make a plan last or, if it already does, how much room it has.
              It reruns the whole plan with one input changed and the rest as entered: the retirement age, year by
              year; the extra savings a month, in $10 steps, rising with inflation in a{' '}
              {isCanada ? 'non-registered' : 'taxable'} account; and the spending, in $100 steps with later changes
              scaled to match. A percentage of the portfolio is searched in steps of 0.1%, up to 10%. Extra savings
              are not solved for then, since a bigger portfolio also spends more.
            </p>
          </Subsection>
        </div>
      </Section>

      <Section title="Risk modeling">
        <p>
          Everywhere but the Risk tab, returns are the same every year. The Risk tab reruns the whole plan through{' '}
          {SIMULATION_COUNT.toLocaleString('en-US')} simulated market histories for each retirement age, and the
          chance shown is the share of them in which the money covers every year to life expectancy.
        </p>
        <Formula>Growth in a year = (1 + return) × e^(market swings × a random draw from the normal curve)</Formula>
        <ul className={`${BULLETS} mt-2.5`}>
          <li>
            The returns you enter are the typical compound growth: half of all years do better and half worse. If
            yours is the plain average of yearly returns, enter a lower one: by about{' '}
            {Object.values(MARKET_SWINGS)
              .map(({ label, deviation }) => `${((deviation ** 2 / 2) * 100).toFixed(1)} points at ${label}`)
              .join(', ')}
            .
          </li>
          <li>
            Market swings are the standard deviation of the logarithm of a year's growth:{' '}
            {Object.values(MARKET_SWINGS)
              .map(({ label, deviation, like }) => `${label} ${Math.round(deviation * 100)}% (${like})`)
              .join(', ')}
            . {MARKET_SWINGS[assumptions.marketSwings ?? DEFAULT_MARKET_SWINGS].label} is in use. The returns
            themselves spread slightly wider.
          </li>
          <li>
            Every retirement age meets the same histories, and the same plan always gives the same answer.
          </li>
          <li>
            The spending tested is an amount after tax, rising with inflation, even when your plan spends a % of the
            portfolio: a percentage shrinks along with the portfolio, so it would make retiring early on very
            little look safe.
          </li>
          <li>
            Each year is drawn on its own, all accounts rise and fall together with the same swings before and after
            retirement, and inflation is steady. Spending is never cut after a bad year.
          </li>
          <li>
            The chance depends heavily on the returns and inflation entered. Beyond that, using a limited number of
            histories leaves it a point or two either way, so chances are rounded to the nearest 5% and an age
            shown for a chance could be off by a year.
          </li>
          <li>
            {isCanada ? 'CPP, OAS' : 'Social Security'} and other income stay as entered at every retirement age,
            though stopping work earlier can lower them.
          </li>
        </ul>
      </Section>

      {/* Tax calculations */}
      <Section title={`Tax calculations ${isCanada ? '(Canada)' : '(United States)'}`}>
        <div className="space-y-8">
          <Subsection title="Federal income tax">
            {isCanada ? (
              <>
                <div className="space-y-2">
                  <Formula>
                    Taxable income = registered account withdrawals + CPP + OAS + pensions and other taxable income
                    streams + taxable capital gains
                  </Formula>
                  <Formula>
                    Federal tax = brackets(taxable income) − basic personal amount × {formatPercent(caLowestFederalRate)}
                  </Formula>
                </div>
                <p className="mt-2.5">
                  CPP and OAS are 100% taxable; US Social Security entered as an income stream counts at 85%, as the
                  Canada–US tax treaty provides. Progressive federal brackets are applied to taxable income, then the{' '}
                  {formatCurrency(CA_BASIC_PERSONAL, currency)} basic personal amount is applied as a non-refundable
                  credit at the lowest rate (worth {formatCurrency(CA_BASIC_PERSONAL * caLowestFederalRate, currency)}).
                  Brackets and the basic personal amount are {CA_TAX_DATA_YEAR} figures, indexed to each year with
                  your inflation assumption. Quebec residents get the{' '}
                  {formatRate(QUEBEC_ABATEMENT_RATE)} federal abatement.
                </p>
                <Formula>
                  From {SENIOR_CREDIT_AGE}: credits also cover the age amount and the pension income amount
                </Formula>
                <p className="mt-2.5">
                  The federal age amount is {formatCurrency(FEDERAL_SENIOR_CREDITS.ageAmount, currency)}, less{' '}
                  {formatRate(AGE_AMOUNT_REDUCTION_RATE)} of net income over{' '}
                  {formatCurrency(FEDERAL_SENIOR_CREDITS.ageThreshold, currency)}; both are indexed. The pension
                  income amount is up to {formatCurrency(FEDERAL_SENIOR_CREDITS.pensionAmount, currency)} of pension
                  income, a figure the law does not index. Registered account withdrawals from {SENIOR_CREDIT_AGE}{' '}
                  count as pension income, as if paid from a RRIF.
                </p>
                <Formula>Taxed as a couple: tax = 2 × tax on half the household's taxable income</Formula>
                <p className="mt-2.5">
                  With “Taxed as” set to a couple under Personal profile, federal and provincial tax are worked out
                  as two returns with half the income each, so each gets its own brackets and basic personal amount.
                  The withdrawal order fills two first brackets, and the OAS clawback is tested on half the income.
                  An even split is an assumption, not a model of each spouse's income.
                </p>
              </>
            ) : (
              <>
                <Formula>
                  Taxable income = pre-tax withdrawals + taxable Social Security + pensions and other taxable income
                  streams − standard deduction
                </Formula>
                <p className="mt-2.5">
                  Progressive brackets are applied to taxable income (see the table below). Brackets and the
                  standard deduction are {TAX_DATA_YEAR} figures, indexed to each year with your inflation
                  assumption. The taxable share of Social Security (0% to 85%) follows the IRS provisional-income
                  phase-in; its thresholds are frozen by law (not inflation-indexed), so most retirees reach the 85%
                  maximum over long horizons.
                </p>
                <Formula>
                  From {SENIOR_AGE}: standard deduction +{' '}
                  {formatCurrency(
                    profile.filingStatus === 'married_filing_jointly'
                      ? ADDITIONAL_STANDARD_DEDUCTION_MARRIED
                      : ADDITIONAL_STANDARD_DEDUCTION_SINGLE
                  )}{' '}
                  per person
                </Formula>
                <p className="mt-2.5">
                  That addition is indexed like the standard deduction. Through {SENIOR_DEDUCTION.lastYear} each
                  person {SENIOR_AGE} or older also deducts {formatCurrency(SENIOR_DEDUCTION.amount)}, less{' '}
                  {formatRate(SENIOR_DEDUCTION.phaseOutRate)} of income over{' '}
                  {formatCurrency(SENIOR_DEDUCTION.phaseOutThresholds.married_filing_jointly)} married filing jointly
                  or {formatCurrency(SENIOR_DEDUCTION.phaseOutThresholds.single)} single. A joint return is taken as
                  two people of your age.
                </p>
                <Formula>
                  Net Investment Income Tax = {formatRate(NIIT_RATE)} × the smaller of (capital gains, income above{' '}
                  {formatCurrency(niitThreshold)})
                </Formula>
                <p className="mt-2.5">
                  Federal tax also includes the Net Investment Income Tax on capital gains, once income (ordinary
                  income before the deduction, plus gains) passes {formatCurrency(NIIT_THRESHOLDS.married_filing_jointly)}{' '}
                  married filing jointly or {formatCurrency(NIIT_THRESHOLDS.single)} single. These thresholds are fixed
                  by law and not indexed, so more of a long retirement's gains reach them.
                </p>
              </>
            )}
          </Subsection>

          <Subsection title="Capital gains tax">
            {isCanada ? (
              <>
                <Formula>Taxable gains = gains × {formatPercent(CAPITAL_GAINS_INCLUSION_RATE_DEFAULT)}</Formula>
                <p className="mt-2.5">
                  Only {formatPercent(CAPITAL_GAINS_INCLUSION_RATE_DEFAULT)} of capital gains are included in taxable
                  income. This taxable portion is added to ordinary income (RRSP/RRIF withdrawals, CPP, OAS and
                  other taxable income) and taxed at your marginal rate under the same progressive brackets.
                </p>
              </>
            ) : (
              <>
                <Formula>Taxable gains = withdrawal × (1 − cost basis ÷ balance)</Formula>
                <p className="mt-2.5">
                  Long-term capital gains rates apply. The rate depends on taxable income: gains stack on top of
                  ordinary income after the standard deduction, and any part of the deduction that ordinary income
                  doesn't use offsets gains first.
                </p>
              </>
            )}
          </Subsection>

          <Subsection title={isCanada ? 'Provincial tax' : 'State tax (simplified)'}>
            {isCanada ? (
              <>
                <Formula>
                  Provincial tax = provincial brackets(taxable income) − provincial basic amount × lowest provincial rate
                </Formula>
                <p className="mt-2.5">
                  {provinceName} has a basic personal amount of {formatCurrency(provincialBasicAmount, currency)},
                  applied as a non-refundable credit at the lowest provincial rate. Provincial brackets vary by
                  province.{' '}
                  {provinceIndexed
                    ? `${provinceName} indexes its brackets and basic personal amount to inflation, so they grow with your inflation assumption${
                        provinceFixedThresholds.length > 0
                          ? `, except the ${provinceFixedThresholds.map(t => formatCurrency(t, currency)).join(' and ')} thresholds, which are fixed in law`
                          : ''
                      }.`
                    : `${provinceName} does not index its brackets or basic personal amount, so they stay at these figures.`}
                  {province === 'ON' &&
                    ` The Ontario surtax is included, and so is the Ontario Health Premium (up to ${formatCurrency(ONTARIO_HEALTH_PREMIUM[ONTARIO_HEALTH_PREMIUM.length - 1].premium, currency)} a person, on amounts the law fixes).`}
                </p>
                <p className="mt-2.5">
                  From {SENIOR_CREDIT_AGE},{' '}
                  {province === 'QC' ? (
                    <>
                      Quebec adds an age amount of {formatCurrency(QUEBEC_SENIOR_CREDITS.ageAmount, currency)} and a
                      retirement income amount of up to{' '}
                      {formatCurrency(QUEBEC_SENIOR_CREDITS.retirementAmount, currency)}, together reduced by{' '}
                      {formatRate(QUEBEC_SENIOR_CREDITS.reductionRate)} of household income over{' '}
                      {formatCurrency(QUEBEC_SENIOR_CREDITS.threshold, currency)}.
                    </>
                  ) : (
                    <>
                      {provinceName} adds an age amount of {formatCurrency(seniorCredits.ageAmount, currency)}, less{' '}
                      {formatRate(AGE_AMOUNT_REDUCTION_RATE)} of net income over{' '}
                      {formatCurrency(seniorCredits.ageThreshold, currency)}, and a pension income amount of up to{' '}
                      {formatCurrency(seniorCredits.pensionAmount, currency)}
                      {seniorCredits.supplement
                        ? `, plus a senior supplement of ${formatCurrency(seniorCredits.supplement, currency)}`
                        : ''}
                      .
                    </>
                  )}
                </p>
              </>
            ) : (
              <>
                <Formula>
                  State tax = (ordinary income other than Social Security + capital gains − standard deduction) ×{' '}
                  {formatPercent(profile.stateTaxRate || 0)}
                </Formula>
                <p className="mt-2.5">
                  One flat rate, applied to that income. Social Security is left out because most states don't tax
                  it. Many states also exempt some pension or other retirement income, or have their own brackets
                  and deductions, so enter an effective rate that reflects your state.
                </p>
              </>
            )}
          </Subsection>
        </div>
      </Section>

      {/* Federal tax brackets */}
      <Section
        title={
          isCanada
            ? `${CA_TAX_DATA_YEAR} Canadian federal tax brackets`
            : `${TAX_DATA_YEAR} federal tax brackets (${filingStatusLabel})`
        }
      >
        <BooktabsTable columns={[{ label: 'Taxable income' }, { label: 'Tax rate', align: 'right' }]}>
          {(isCanada ? CA_FEDERAL_BRACKETS : taxBrackets).map((bracket, index) => (
            <tr key={index} className={ROW}>
              <td className={STUB}>{formatBracketRange(bracket.min, bracket.max, currency)}</td>
              <td className={FIGURE}>{formatRate(bracket.rate)}</td>
            </tr>
          ))}
        </BooktabsTable>
        <TableNote>
          {isCanada
            ? `Basic personal amount of ${formatCurrency(CA_BASIC_PERSONAL, currency)} is a non-refundable tax credit at the ${formatPercent(caLowestFederalRate)} lowest rate (worth ${formatCurrency(CA_BASIC_PERSONAL * caLowestFederalRate, currency)}); it reduces tax rather than taxable income.`
            : `Standard deduction of ${formatCurrency(standardDeduction)} is subtracted before applying brackets.`}{' '}
          Figures are in {isCanada ? CA_TAX_DATA_YEAR : TAX_DATA_YEAR} dollars; other years' are indexed from them with
          your inflation assumption.
        </TableNote>
      </Section>

      {/* Provincial tax brackets (Canada only) */}
      {isCanada && (
        <Section title={`${CA_TAX_DATA_YEAR} provincial tax brackets (${provinceName})`}>
          <BooktabsTable columns={[{ label: 'Taxable income' }, { label: 'Tax rate', align: 'right' }]}>
            {provincialBrackets.map((bracket, index) => (
              <tr key={index} className={ROW}>
                <td className={STUB}>{formatBracketRange(bracket.min, bracket.max, currency)}</td>
                <td className={FIGURE}>{formatRate(bracket.rate)}</td>
              </tr>
            ))}
          </BooktabsTable>
          <TableNote>Provincial basic personal amount: {formatCurrency(provincialBasicAmount, currency)}</TableNote>
        </Section>
      )}

      {/* Capital gains brackets (US only) */}
      {!isCanada && (
        <Section title={`${TAX_DATA_YEAR} long-term capital gains rates (${filingStatusLabel})`}>
          <BooktabsTable columns={[{ label: 'Taxable income, gains included' }, { label: 'Capital gains rate', align: 'right' }]}>
            {capitalGainsBrackets.map((bracket, index) => (
              <tr key={index} className={ROW}>
                <td className={STUB}>{formatBracketRange(bracket.min, bracket.max)}</td>
                <td className={FIGURE}>{formatRate(bracket.rate)}</td>
              </tr>
            ))}
          </BooktabsTable>
        </Section>
      )}

      {/* RMD/RRIF table */}
      <Section title={isCanada ? 'RRIF minimum withdrawal table' : 'Required minimum distribution (RMD) table'}>
        <Subsection title={isCanada ? 'RRIF minimum formula' : 'RMD formula'}>
          {isCanada ? (
            <>
              <Formula>Minimum withdrawal = balance × minimum percentage</Formula>
              <p className="mt-2.5">
                You must convert your RRSP to a RRIF by the end of the year you turn {RRIF_START_AGE}. No minimum is
                required in the year a RRIF is opened, so minimums begin in the year you turn {RRIF_FIRST_MINIMUM_AGE}.
                Each year's percentage is set by your age on January 1. An account entered as a RRIF or LIF owes a
                minimum every year: before {RRIF_START_AGE} the percentage is 1 ÷ (90 − age on January 1), and from{' '}
                {RRIF_START_AGE} it follows the table below.
              </p>
            </>
          ) : (
            <>
              <Formula>RMD = pre-tax account balance ÷ life expectancy divisor</Formula>
              <p className="mt-2.5">
                RMDs begin at age {rmdStartAge} per the SECURE 2.0 Act (73 if born before 1960, 75 if born in 1960 or
                later; your birth year is estimated from your age). The divisor decreases with age, requiring larger
                withdrawals.
              </p>
            </>
          )}
        </Subsection>

        <div className="mt-6">
          <BooktabsTable
            columns={
              isCanada
                ? [{ label: 'Age on Jan 1' }, { label: 'Minimum %', align: 'right' }]
                : [{ label: 'Age' }, { label: 'Divisor', align: 'right' }, { label: '% of balance', align: 'right' }]
            }
          >
            {isCanada
              ? RRIF_MINIMUM_TABLE.filter((_, i) => i % 4 === 0 || i === RRIF_MINIMUM_TABLE.length - 1).map(entry => (
                  <tr key={entry.age} className={ROW}>
                    <td className={STUB}>{entry.age}</td>
                    <td className={FIGURE}>{(entry.minimumPercentage * 100).toFixed(2)}%</td>
                  </tr>
                ))
              : RMD_TABLE.filter((_, i) => i % 5 === 0 || i === RMD_TABLE.length - 1).map(entry => (
                  <tr key={entry.age} className={ROW}>
                    <td className={STUB}>{entry.age}</td>
                    <td className={FIGURE}>{entry.divisor.toFixed(1)}</td>
                    <td className={FIGURE}>{((1 / entry.divisor) * 100).toFixed(2)}%</td>
                  </tr>
                ))}
          </BooktabsTable>
          <TableNote>
            {isCanada
              ? 'Based on CRA RRIF minimum withdrawal rates. Showing every 4th year; full table used in calculations.'
              : 'Based on IRS Uniform Lifetime Table. Showing every 5th year; full table used in calculations.'}
          </TableNote>
        </div>
      </Section>

      {/* Government benefits */}
      <Section title={isCanada ? 'Government benefits (CPP & OAS)' : 'Retirement income streams'}>
        {isCanada ? (
          <div className="space-y-8">
            <Subsection title="Canada Pension Plan (CPP)">
              <ul className={BULLETS}>
                <li>
                  Maximum monthly benefit at {CPP_START_AGE_DEFAULT}: {formatCurrency(CPP_MAX_MONTHLY, currency)}/month
                  (the maximum for a pension starting in January 2026; the 2027 figure was not yet published)
                </li>
                <li>
                  Can start as early as age {CPP_START_AGE_MIN} (reduced) or as late as {CPP_START_AGE_MAX}{' '}
                  (increased); a start age outside that range is moved to the nearest one
                </li>
                <li>
                  Early reduction: {formatRate(CPP_EARLY_REDUCTION_RATE)} per month before age {CPP_START_AGE_DEFAULT}
                </li>
                <li>
                  Late increase: {formatRate(CPP_LATE_INCREASE_RATE)} per month after age {CPP_START_AGE_DEFAULT}
                </li>
                <li>CPP income is 100% taxable</li>
              </ul>
            </Subsection>
            <Subsection title="Old Age Security (OAS)">
              <ul className={BULLETS}>
                <li>
                  Maximum monthly benefit at {OAS_START_AGE_MIN}: {formatCurrency(OAS_MAX_MONTHLY, currency)}/month
                </li>
                <li>
                  Starts at an age from {OAS_START_AGE_MIN} to {OAS_START_AGE_MAX}; deferral increases the benefit by{' '}
                  {formatRate(OAS_DEFERRAL_INCREASE_RATE)} per month
                </li>
                <li>
                  {formatRate(OAS_AGE_75_INCREASE_RATE)} higher from age {OAS_AGE_75_INCREASE_AGE}, on top of any
                  deferral increase
                </li>
                <li>
                  Clawback (the OAS recovery tax): {formatRate(OAS_CLAWBACK_RATE)} of net income above{' '}
                  {formatCurrency(OAS_CLAWBACK_THRESHOLD, currency)} (the {CA_TAX_DATA_YEAR} threshold, assumed to grow
                  with inflation), up to the whole pension
                </li>
                <li>
                  The law assesses the clawback on the same year's income. The calculator uses the prior year's
                  simulated taxable income, including the full OAS before its clawback, as a timing simplification;
                  the first retirement year uses an estimate from that year's spending
                </li>
                <li>OAS income is 100% taxable</li>
              </ul>
            </Subsection>
          </div>
        ) : (
          <Subsection title="Income streams">
            <ul className={BULLETS}>
              <li>
                Configure Social Security, pensions, and other retirement income in the Income streams panel
              </li>
              <li>
                Each stream has a name, monthly amount, start age, optional end age (the last age paid), and tax
                treatment
              </li>
              <li>
                Benefits are inflation-adjusted annually, except streams marked as a fixed payment (many private
                pensions and annuities), which pay the same nominal amount every year
              </li>
              <li>
                Social Security streams: 0–85% taxable via the IRS provisional-income phase-in (thresholds frozen by
                law)
              </li>
              <li>Pension and other income streams: 100% taxable as ordinary income</li>
              <li>Tax-free streams (e.g., VA disability): excluded from taxable income</li>
            </ul>
          </Subsection>
        )}
      </Section>

      {/* Important notes */}
      {/* Set as a ruled remark, like the callouts on the summary page. */}
      <section className="border-l-2 border-warn pl-5">
        <h3 className="mb-3 flex items-center gap-2.5 type-title text-warn">
          <WarningIcon />
          Important notes & limitations
        </h3>
        <div className="space-y-5 text-ink">
          <div>
            <h4 className="mb-1.5 type-heading">Tax rules</h4>
            <ul className={BULLETS}>
              <li>
                Tax brackets, deductions and personal amounts
                {isCanada ? '' : ', the bracket-fill target and contribution limits'} are{' '}
                {isCanada ? CA_TAX_DATA_YEAR : TAX_DATA_YEAR} figures, indexed to each year with your inflation
                assumption rather than with actual inflation.
                {isCanada
                  ? ` Provincial brackets are indexed the same way, except Ontario's ${(PROVINCIAL_FIXED_THRESHOLDS.ON ?? []).map(t => formatCurrency(t, currency)).join(' and ')} thresholds, which are fixed in law. Manitoba and Prince Edward Island do not index by law (they change their brackets in budgets) but are modeled as keeping pace with inflation. British Columbia's pause on indexing for 2027–2030 and Alberta's 2% cap on it are not modeled.`
                  : ' The thresholds for taxing Social Security and for the Net Investment Income Tax are fixed by law and stay fixed.'}
              </li>
              {isCanada ? (
                <>
                  <li>
                    The credits modeled are the basic personal amount, at its maximum (its phase-down at high incomes
                    is ignored), and from {SENIOR_CREDIT_AGE} the age and pension income amounts. Others, such as
                    Quebec's amount for living alone and Nova Scotia's credit for low-income seniors, are not.
                  </li>
                  <li>
                    Every income stream taxed as a pension counts toward the pension income amount from{' '}
                    {SENIOR_CREDIT_AGE}, though a spouse's CPP or OAS entered that way would not qualify. Pensions
                    that qualify before {SENIOR_CREDIT_AGE} get no credit until then.
                  </li>
                  <li>
                    Quebec has a separate tax system; calculations use simplified Quebec brackets and apply the{' '}
                    {formatRate(QUEBEC_ABATEMENT_RATE)} federal abatement for Quebec residents.
                  </li>
                  <li>
                    The Ontario surtax ({formatRate(ONTARIO_SURTAX.rate1)}/{formatRate(ONTARIO_SURTAX.rate2)} on basic
                    provincial tax) and the Ontario Health Premium (up to{' '}
                    {formatCurrency(ONTARIO_HEALTH_PREMIUM[ONTARIO_HEALTH_PREMIUM.length - 1].premium, currency)} a
                    person a year, not indexed) are modeled, the premium as part of provincial tax.
                  </li>
                </>
              ) : (
                <>
                  <li>
                    Itemized deductions are not modeled. The deductions for people {SENIOR_AGE} and older follow your
                    age for both spouses, so they start too early or late for a spouse of a different age.
                  </li>
                  <li>Filing status is single or married filing jointly; head of household is not available.</li>
                  <li>
                    State tax is one flat rate on income other than Social Security. Actual state taxes vary widely,
                    so enter an effective rate for your state.
                  </li>
                  <li>
                    Social Security taxability uses the provisional-income phase-in (0% to 85%). The bracket-fill
                    step estimates with the 85% maximum before the year's exact income is known.
                  </li>
                  <li>Medicare premium surcharges on higher incomes (IRMAA) are not modeled.</li>
                </>
              )}
              <li>
                {isCanada ? 'Non-registered' : 'Taxable'} account cost basis starts from the account's Cost basis input (defaulting to the full
                current balance) and grows with each contribution; investment growth is treated as unrealized gains
                until withdrawn.
              </li>
              <li>
                Annual taxes on dividends and interest inside {isCanada ? 'non-registered' : 'taxable'} accounts (tax drag) are not modeled; gains are
                only taxed when withdrawn.
              </li>
            </ul>
          </div>

          <div>
            <h4 className="mb-1.5 type-heading">Accounts and withdrawals</h4>
            <ul className={BULLETS}>
              {isCanada ? (
                <>
                  <li>TFSA withdrawals are completely tax-free.</li>
                  <li>
                    RRSPs, employer RRSPs, FHSAs and LIRAs take RRIF minimum withdrawals from age{' '}
                    {RRIF_FIRST_MINIMUM_AGE}; an account entered as a RRIF or LIF takes them every year.
                  </li>
                  <li>
                    LIRA and LIF money is drawn like any registered account: locked-in rules, such as no withdrawals
                    from a LIRA and a yearly LIF maximum, are not modeled.
                  </li>
                  <li>
                    FHSA balances are modeled as transferring to an RRSP if unused, and are treated as fully taxable
                    on withdrawal like other registered accounts.
                  </li>
                  <li>No RRSP or TFSA contribution room is checked; contributions are projected as entered.</li>
                </>
              ) : (
                <>
                  <li>
                    Roth withdrawals are treated as tax- and penalty-free at any age. In reality, earnings withdrawn
                    before 59½, or within 5 years of opening the Roth, can be taxed and penalized.
                  </li>
                  <li>
                    HSA withdrawals are treated as tax-free spending on qualified medical expenses at any age. Spent
                    on anything else they are taxed, and penalized before 65.
                  </li>
                  <li>
                    The 10% penalty applies to every pre-tax withdrawal before 59½; exceptions such as the rule of 55
                    and 72(t) payments are not modeled.
                  </li>
                  <li>
                    Contribution checks leave out IRA income limits, the rule that high earners' catch-up
                    contributions must go to Roth, and the end of HSA contributions once you enroll in Medicare.
                  </li>
                  <li>
                    Your birth year is estimated from your age, so the RMD start age (73 or 75) can be a year off.
                  </li>
                </>
              )}
              <li>
                Employer match dollar caps stay at the amount entered; they do not rise with inflation or pay.
              </li>
              <li>
                Nothing is withdrawn before retirement, so if you work past the{' '}
                {isCanada ? 'RRIF minimum age' : 'RMD age'}, {isCanada ? 'minimums' : 'RMDs'} start only when you
                retire.
              </li>
              <li>
                Only {isCanada ? 'RRIF minimums' : 'RMDs'} beyond the year's spending are reinvested. Income streams
                and benefits larger than your spending are treated as spent.
              </li>
            </ul>
          </div>

          <div>
            <h4 className="mb-1.5 type-heading">Returns, spending and income</h4>
            <ul className={BULLETS}>
              <li>
                Returns are the same every year, except in the Risk tab; actual returns vary. After retirement every account earns the
                single Return in retirement.
              </li>
              <li>
                With spending set as a % of the portfolio, the amount is your total spending before tax: income
                counts toward it and taxes are paid out of it. The summary shows the first year after tax; later
                years can leave a little more or less. Set spending as an amount to have withdrawals cover the tax.
              </li>
              <li>
                What would make a plan last is solved with {isCanada ? 'CPP, OAS' : 'Social Security'} and other income
                as entered. Retiring at another age could change those amounts, so update them if you change it.
              </li>
              {isCanada ? (
                <>
                  <li>CPP and OAS benefits are fully (100%) taxable.</li>
                  <li>
                    The OAS clawback is based on the prior year's simulated taxable income, with the full OAS before
                    its clawback (the first retirement year is estimated from that year's spending); the law uses the
                    same year's income. The clawback threshold is assumed to grow with inflation, matching how it is
                    indexed in law.
                  </li>
                </>
              ) : (
                <li>
                  Social Security is entered as an income stream at the amount for the age you claim; claiming
                  earlier or later does not change it, so enter your estimate for that age.
                </li>
              )}
            </ul>
          </div>

          <div>
            <h4 className="mb-1.5 type-heading">Couples</h4>
            <ul className={BULLETS}>
              <li>
                A couple is modeled as one household on your timeline: retirement age is when withdrawals begin for
                both of you, a spouse's{' '}
                {isCanada
                  ? 'RRIF minimums are'
                  : 'required minimum distributions, early-withdrawal penalties and catch-up contributions are'}{' '}
                timed by your age, and nothing changes when one of you dies (no survivor benefits, no change in
                {isCanada ? ' tax' : ' filing status'} or spending).
              </li>
              {isCanada && (
                <li>
                  Taxed as a couple, tax is twice the tax on half the household's income, and the OAS clawback is
                  tested on half. That is the best case: real pension income splitting covers RRIF and pension
                  income from 65, not CPP, OAS or capital gains, so tax can be understated, mostly before 65 or when
                  one spouse has most of the income. A spouse's CPP and OAS are entered as income streams, and no
                  clawback is applied to them.
                </li>
              )}
            </ul>
          </div>

          <p>This calculator is for educational purposes and should not replace professional financial advice.</p>
        </div>
      </section>
    </div>
  );
}
