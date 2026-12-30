import { ReactNode, useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  Account,
  AccumulationResult,
  RetirementResult,
  Profile,
  Assumptions,
  IncomeStream,
  YearlyWithdrawal,
} from '../types';
import {
  SHORTFALL_TOLERANCE,
  STANDARD_DEDUCTION_MFJ,
  STANDARD_DEDUCTION_SINGLE,
  TAX_DATA_YEAR,
  currentCalendarYear,
} from '../utils/constants';
import { useCountry } from '../contexts/CountryContext';
import { inflationFactor, presentValue } from '../utils/export/realDollars';
import { formatCompactCurrency, formatCurrency as formatCurrencyWithCode } from '../utils/format';
import { effectiveRetirementAge } from '../utils/projections';
import { isCouplePlan, isSpouseAccount } from '../utils/couple';
import { activeSpendingSteps, spendsAmount } from '../utils/spending';
import { RetirementTimeline, type TimelineEvent } from './RetirementTimeline';
import { Collapse } from './Collapse';
import { useTap } from '../hooks/useTap';
import { AgesCallout } from './AgesCallout';
import { Callout } from './Callout';
import { NO_CHANGE, planFigures, type PlanChanges } from '../utils/planCompare';
import { LENS_APPEAR_TRANSITION, lensEdgeTransition } from './lens';

interface SummaryCardsProps {
  accounts: Account[];
  profile: Profile;
  assumptions: Assumptions;
  incomeStreams: IncomeStream[];
  accumulationResult: AccumulationResult;
  retirementResult: RetirementResult;
  /**
   * Portfolio needed at retirement (nominal, as the engine gives it) for spending to last, in the
   * "Amount I'll spend" mode; null otherwise.
   */
  requiredPortfolio?: number | null;
  /** How the figures differ from the plan's saved version; unset without unsaved changes. */
  changes?: PlanChanges;
  onCompare?: () => void;
}

function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

/** Formula line and supporting notes for a figure's "how it's calculated" note. */
function Derivation({ formula, children }: { formula?: ReactNode; children?: ReactNode }) {
  return (
    <div className="text-sm leading-relaxed">
      {formula && <p className="num font-medium text-ink mb-1.5">{formula}</p>}
      {children && <div className="text-ink-2 space-y-1">{children}</div>}
    </div>
  );
}

/** Blue like the toolbar's "Edited", so the two read together; quiet where nothing moved. */
const changeClass = (change: string) => (change === NO_CHANGE ? 'text-ink-2' : 'font-medium text-focus');

interface Tile {
  id: string;
  label: string;
  /** Exact value: shown on hover and to screen readers. */
  fullValue: string;
  /** Compact value shown in the table. */
  value: string;
  valueClassName?: string;
  change?: string;
  note?: string;
  noteClassName?: string;
  formula?: ReactNode;
  details?: ReactNode;
}

/** Inset of the lens from the edges of the cell it sits behind. */
const LENS_INSET_X = 6;
const LENS_INSET_Y = 7;

interface LensBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** Which edges of the selected cell lie on the table's outer edges. */
  atLeft: boolean;
  atTop: boolean;
  atRight: boolean;
  atBottom: boolean;
}

export function SummaryCards({
  accounts,
  profile,
  assumptions,
  incomeStreams,
  accumulationResult,
  retirementResult,
  requiredPortfolio = null,
  changes,
  onCompare,
}: SummaryCardsProps) {
  const { country, config: countryConfig } = useCountry();
  const isCanada = country === 'CA';
  const couple = isCouplePlan(profile, country);
  const currency = isCanada ? 'CAD' : 'USD';
  const formatCurrency = (value: number) => formatCurrencyWithCode(value, currency);
  const [openTile, setOpenTile] = useState<string | null>(null);
  // The last selected figure, so its details stay visible while they close.
  const [shownTile, setShownTile] = useState<string | null>(null);
  const [heroOpen, setHeroOpen] = useState(false);
  // Touch activates on finger-up (see useTap): the key figures share the page
  // with charts that keep it changing for a while after it opens.
  const tap = useTap();
  const heroDetailsId = useId();
  const tileDetailsId = useId();

  // The glass lens sits behind the selected key figure. It is placed from the
  // cell's measured offset, so it follows wrapping and font swaps. When the
  // selection closes it fades out in place; the next selection appears where
  // it is rather than sweeping in from wherever it was last. Edges on the
  // table's outer edges settle without overshoot (see lens.ts).
  const tableRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());
  const [lens, setLens] = useState<LensBox | null>(null);
  const [animate, setAnimate] = useState(false);

  const measure = useCallback(() => {
    if (!openTile) return;
    const table = tableRef.current;
    const cell = cellRefs.current.get(openTile);
    if (!table || !cell) return;
    const cellRight = table.clientWidth - cell.offsetLeft - cell.offsetWidth;
    const cellBottom = table.clientHeight - cell.offsetTop - cell.offsetHeight;
    const next: LensBox = {
      left: cell.offsetLeft + LENS_INSET_X,
      top: cell.offsetTop + LENS_INSET_Y,
      right: cellRight + LENS_INSET_X,
      bottom: cellBottom + LENS_INSET_Y,
      atLeft: cell.offsetLeft < 1,
      atTop: cell.offsetTop < 1,
      atRight: cellRight < 1,
      atBottom: cellBottom < 1,
    };
    setLens(prev =>
      prev &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.right === next.right &&
      prev.bottom === next.bottom
        ? prev
        : next
    );
  }, [openTile]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useLayoutEffect(() => {
    const table = tableRef.current;
    if (!table) return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(table);
    document.fonts?.ready.then(measure);
    return () => observer.disconnect();
  }, [measure]);

  // Enable the slide only once the lens has a resting place.
  useLayoutEffect(() => {
    if (openTile && lens && !animate) {
      const frame = requestAnimationFrame(() => setAnimate(true));
      return () => cancelAnimationFrame(frame);
    }
  }, [openTile, lens, animate]);

  const selectTile = (id: string | null) => {
    // Opening from closed: snap to the new cell instead of sweeping in from
    // wherever the lens faded out last time.
    if (id && !openTile) setAnimate(false);
    if (id) setShownTile(id);
    setOpenTile(id);
  };

  const { totalAtRetirement, breakdownByGroup } = accumulationResult;
  const accountGroupings = countryConfig.getAccountGroupings();
  const { portfolioDepletionAge, lifetimeTaxesPaid, yearlyWithdrawals } = retirementResult;

  // A retirement age at or before today's age means the plan is already
  // retired: the engine starts the retirement phase today.
  const retireAge = effectiveRetirementAge(profile);
  const alreadyRetired = profile.retirementAge <= profile.currentAge;
  const portfolioPhrase = alreadyRetired ? 'portfolio today' : 'portfolio at retirement';
  const firstYearPhrase = alreadyRetired ? 'this year' : 'in your first year of retirement';

  // The plan needs at least one year after retirement starts.
  const hasInvalidAges = profile.lifeExpectancy <= retireAge;
  // Nothing was simulated, so there are no retirement figures to show.
  const noRetirement = yearlyWithdrawals.length === 0;

  // The simulation runs through the life-expectancy year, so the portfolio can
  // run out early, run out in that final year, or never run out.
  const depletes = portfolioDepletionAge !== null && portfolioDepletionAge !== undefined;
  const depletesEarly = depletes && portfolioDepletionAge < profile.lifeExpectancy;
  const depletesAtEnd = depletes && !depletesEarly;
  const yearsShort = depletesEarly ? profile.lifeExpectancy - portfolioDepletionAge : 0;
  const yearsShortText = `${yearsShort} ${yearsShort === 1 ? 'year' : 'years'}`;

  const standardDeduction = profile.filingStatus === 'married_filing_jointly'
    ? STANDARD_DEDUCTION_MFJ
    : STANDARD_DEDUCTION_SINGLE;

  const yearsToRetirement = retireAge - profile.currentAge;
  // The simulation covers every age from retirement through life
  // expectancy, both included.
  const retirementYears = Math.max(0, profile.lifeExpectancy - retireAge + 1);
  const retirementYearsText = `${retirementYears} ${retirementYears === 1 ? 'year' : 'years'}`;

  // The engine works in the future dollars of each year; everything here is
  // shown in today's dollars, so the figures can be judged against each other
  // and against what things cost now. The key figures come from planFigures,
  // as Compare's do, so the two always agree.
  const inflationRate = assumptions.inflationRate;
  const atRetirement = (nominal: number) => presentValue(nominal, yearsToRetirement, inflationRate);
  // Each year is deflated by its own factor, then summed: a single factor on
  // the total would weigh early and late dollars alike.
  const lifetime = (amount: (year: YearlyWithdrawal) => number) =>
    yearlyWithdrawals.reduce(
      (sum, y) => sum + presentValue(amount(y), y.age - profile.currentAge, inflationRate),
      0
    );
  const figures = planFigures(profile, assumptions, accumulationResult, retirementResult);
  const portfolio = atRetirement(totalAtRetirement);
  const annualSpending = figures?.afterTaxSpending ?? 0;
  const monthlySpending = annualSpending / 12;
  const beforeTaxSpending = figures?.beforeTaxSpending ?? 0;
  const lifetimeTaxes = figures?.taxes ?? 0;
  const lifetimePenalties = figures?.penalties ?? 0;
  const finalBalance = figures?.leftOver ?? 0;
  const lifetimeFederalTax = lifetime(y => y.federalTax);
  const lifetimeStateTax = lifetime(y => y.stateTax);

  // Lifetime effective tax rate, dollar-weighted (total tax / total income).
  // Matches the taxes export footer; an unweighted average of yearly rates
  // would let low-income years dilute the figure.
  const lifetimeGrossIncome = yearlyWithdrawals.reduce((sum, y) => sum + y.grossIncome, 0);
  const avgEffectiveTaxRate = lifetimeGrossIncome > 0
    ? lifetimeTaxesPaid / lifetimeGrossIncome
    : 0;

  // Averaged over the years that had a penalty, not every retirement year.
  const penaltyYears = yearlyWithdrawals.filter(y => y.totalPenalties > 0).length;
  const penaltyYearsText = penaltyYears === 1 ? 'the 1 year' : `the ${penaltyYears} years`;
  const avgAnnualPenalty = penaltyYears > 0 ? lifetimePenalties / penaltyYears : 0;

  // Future-dollar amounts are mentioned only where they differ.
  const differs = (nominal: number, real: number) => Math.round(nominal) !== Math.round(real);
  const retirementDollars = `${currentCalendarYear() + yearsToRetirement} dollars`;

  const groups = accountGroupings
    .filter(g => (breakdownByGroup[g.id] || 0) > 0)
    .map(g => {
      const nominal = breakdownByGroup[g.id] || 0;
      return {
        ...g,
        nominal,
        amount: atRetirement(nominal),
        share: totalAtRetirement > 0 ? nominal / totalAtRetirement : 0,
      };
    });

  // "Amount I'll spend" mode: the headline is compared with the portfolio needed.
  const amountMode = spendsAmount(assumptions);
  // The engine's rule: changes dated at or before the plan's retirement age
  // are ignored. The first year's spending already includes any change in
  // effect by then (an already-retired plan), so only later ones are listed.
  const spendingSteps = activeSpendingSteps(assumptions, retireAge);
  const firstYear = yearlyWithdrawals[0];
  const showNeeded = amountMode && requiredPortfolio !== null;
  const needed = atRetirement(requiredPortfolio ?? 0);
  const surplus = portfolio - needed;
  // Within half a percent reads as on target rather than a surplus or gap.
  const onTarget = Math.abs(surplus) <= 0.005 * Math.max(portfolio, 1);
  const surplusClass = onTarget ? 'text-ink' : surplus > 0 ? 'text-good' : 'text-bad';
  const surplusText = onTarget
    ? 'on target'
    : `${formatCurrency(Math.abs(surplus))} ${surplus > 0 ? 'surplus' : 'short'}`;

  // The first year's amounts, in today's dollars.
  const firstTarget = atRetirement(firstYear?.targetSpending ?? 0);
  const firstWithdrawal = atRetirement(firstYear?.totalWithdrawal ?? 0);
  const firstIncome = atRetirement(firstYear ? Math.max(0, firstYear.grossIncome - firstYear.totalWithdrawal) : 0);
  const firstTax = atRetirement(firstYear?.totalTax ?? 0);
  const firstReinvested = atRetirement(firstYear?.reinvestedAmount ?? 0);
  const firstShort = (firstYear?.spendingShortfall ?? 0) > 0;
  const reinvestedNote = firstReinvested >= 0.5
    ? ` The minimum withdrawal is more than that needs, so ${formatCurrency(firstReinvested)} is reinvested.`
    : '';
  const nominalSpending = annualSpending * inflationFactor(yearsToRetirement, inflationRate);
  const futureSpending = differs(nominalSpending, annualSpending) && (
    <p>
      In {retirementDollars}, that first year is {formatCurrency(nominalSpending)} after tax.
    </p>
  );
  const spendingDetails = (
    <>
      <p>
        {formatCurrency(firstTarget)} a year after tax, rising with {formatPercent(inflationRate)} inflation so it
        keeps its buying power.
      </p>
      {firstShort && (
        <p className="text-bad">
          The first year falls short of that: accounts and income leave {formatCurrency(annualSpending)} after tax.
        </p>
      )}
      {!firstShort && firstTax >= 0.5 && (
        <p>
          To spend that, the first year withdraws {formatCurrency(firstWithdrawal)} and pays{' '}
          {formatCurrency(firstTax)} in tax
          {firstIncome > 0 ? ', with income streams and benefits covering the rest.' : '.'}
          {reinvestedNote}
        </p>
      )}
      {spendingSteps.length > 0 && (
        <p>
          Then{' '}
          {spendingSteps
            .map(step => `${formatCurrency(step.annualSpending)} from age ${step.fromAge}`)
            .join(', ')}
          .
        </p>
      )}
      {futureSpending}
    </>
  );

  const rateDetails = (
    <>
      <p>
        Your budget {firstYearPhrase} is {formatPercent(assumptions.safeWithdrawalRate)} of your{' '}
        {formatCurrency(portfolio)} {portfolioPhrase}: {formatCurrency(firstTarget)} before tax. It then rises with{' '}
        {formatPercent(inflationRate)} inflation, so it keeps its buying power. What is left after tax can change
        from year to year, as the tax does.
      </p>
      <p>
        {firstIncome > firstTarget + 0.5
          ? 'Income streams and benefits already bring in more than the budget in the first year, and all of it counts as spending.'
          : 'Income streams and benefits count toward the budget: they reduce what is withdrawn rather than being added on top.'}
      </p>
      {firstYear && (
        <p>
          In the first year, {formatCurrency(firstWithdrawal)} comes from your accounts
          {firstIncome > 0 && <> and {formatCurrency(firstIncome)} from income streams and benefits</>}, and{' '}
          {formatCurrency(firstTax)} goes to tax.{reinvestedNote}
        </p>
      )}
      {futureSpending}
    </>
  );

  // From rounded amounts, so the line adds up as shown.
  const spendingTax = Math.round(beforeTaxSpending) - Math.round(annualSpending);
  const beforeTaxText = Math.abs(beforeTaxSpending - firstTarget) < 1
    ? `${formatCurrency(portfolio)} ${portfolioPhrase} × ${formatPercent(assumptions.safeWithdrawalRate)} = ${formatCurrency(beforeTaxSpending)} before tax`
    : `${formatCurrency(beforeTaxSpending)} before tax`;
  const annualFormula = amountMode
    ? `${formatCurrency(annualSpending)} a year, after tax`
    : `${beforeTaxText}, − ${formatCurrency(spendingTax)} tax = ${formatCurrency(annualSpending)}`;
  const spendingNote = (perYear: number) => {
    if (amountMode) {
      return firstShort ? `Short of the ${formatCompactCurrency(firstTarget / perYear)} planned` : 'After tax';
    }
    return spendingTax > 0
      ? `After tax in the first year, ${formatCompactCurrency(beforeTaxSpending / perYear)} before`
      : 'In the first year, with no tax due';
  };
  const spendingNoteClass = amountMode && firstShort ? 'text-bad' : undefined;

  const tiles: Tile[] = [
    {
      id: 'monthly',
      change: changes?.monthly,
      label: 'Monthly spending',
      fullValue: formatCurrency(monthlySpending),
      value: formatCompactCurrency(monthlySpending),
      note: spendingNote(12),
      noteClassName: spendingNoteClass,
      formula: `${annualFormula}, ÷ 12 = ${formatCurrency(monthlySpending)}`,
      details: amountMode ? spendingDetails : rateDetails,
    },
    {
      id: 'annual',
      change: changes?.annual,
      label: 'Annual spending',
      fullValue: formatCurrency(annualSpending),
      value: formatCompactCurrency(annualSpending),
      note: spendingNote(1),
      noteClassName: spendingNoteClass,
      formula: annualFormula,
      details: amountMode ? spendingDetails : rateDetails,
    },
    {
      id: 'longevity',
      change: changes?.longevity,
      label: 'Portfolio lasts',
      fullValue: portfolioDepletionAge ? `Until age ${portfolioDepletionAge}` : `Past age ${profile.lifeExpectancy}`,
      value: portfolioDepletionAge ? `Age ${portfolioDepletionAge}` : `Past ${profile.lifeExpectancy}`,
      valueClassName: depletesEarly ? 'text-bad' : depletesAtEnd ? 'text-warn' : undefined,
      note: depletesEarly
        ? `Runs out ${yearsShortText} early`
        : depletesAtEnd
          ? 'Runs out in the final year'
          : finalBalance >= 1
            ? `With ${formatCompactCurrency(finalBalance)} left`
            : 'Spending covered every year',
      noteClassName: depletesEarly ? 'text-bad' : depletesAtEnd ? 'text-warn' : undefined,
      formula: `Simulated year by year: the first age at which the portfolio can't cover that year's spending (short by more than ${formatCurrency(SHORTFALL_TOLERANCE)})`,
      details: (
        <>
          <p>
            Simulation runs from age {retireAge} through {profile.lifeExpectancy} ({retirementYearsText}),
            with every account earning the {formatPercent(assumptions.retirementReturnRate)} Return in retirement.
          </p>
          {depletesEarly ? (
            <p className="text-bad">
              The portfolio runs out {yearsShortText} before your planned life expectancy.
            </p>
          ) : depletesAtEnd ? (
            <p className="text-warn">
              The portfolio runs out at age {portfolioDepletionAge}, the final year of the plan, leaving no margin
              for a longer life or weaker returns.
            </p>
          ) : (
            <p className="text-good">
              Final balance at age {profile.lifeExpectancy}: {formatCurrency(finalBalance)}
            </p>
          )}
        </>
      ),
    },
    {
      id: 'taxes',
      change: changes?.taxes,
      label: 'Taxes in retirement',
      fullValue: formatCurrency(lifetimeTaxes),
      value: formatCompactCurrency(lifetimeTaxes),
      valueClassName: lifetimeTaxes >= 0.5 ? 'text-tax' : undefined,
      note: `Over ${retirementYearsText}`,
      formula: isCanada
        ? 'Federal + provincial taxes + early withdrawal penalties, summed over every retirement year'
        : 'Federal + state taxes + early withdrawal penalties, summed over every retirement year',
      details: (
        <>
          <p>Over {retirementYearsText} of retirement:</p>
          <ul className="space-y-0.5 pl-3">
            <li>Federal taxes: {formatCurrency(lifetimeFederalTax)}</li>
            <li>{isCanada ? 'Provincial' : 'State'} taxes: {formatCurrency(lifetimeStateTax)}</li>
            {lifetimePenalties > 0 && <li>Early withdrawal penalties: {formatCurrency(lifetimePenalties)}</li>}
          </ul>
          <p>Effective tax rate in retirement: {formatPercent(avgEffectiveTaxRate)}</p>
          {differs(lifetimeTaxesPaid, lifetimeTaxes) && (
            <p>
              Each year's tax is put in today's dollars, then added up. In the future dollars of each year it comes
              to {formatCurrency(lifetimeTaxesPaid)}.
            </p>
          )}
          {!isCanada && (
            <p>
              Standard deduction: {formatCurrency(standardDeduction)} in {TAX_DATA_YEAR} (
              {profile.filingStatus === 'married_filing_jointly' ? 'married filing jointly' : 'single'}), indexed
              with inflation in later years
            </p>
          )}
        </>
      ),
    },
    ...(lifetimePenalties > 0
      ? [{
          id: 'penalties',
          change: changes?.penalties,
          label: 'Early withdrawal penalties',
          fullValue: formatCurrency(lifetimePenalties),
          value: formatCompactCurrency(lifetimePenalties),
          valueClassName: 'text-bad',
          note: penaltyYears === 1
            ? 'In 1 year'
            : `Avg ${formatCompactCurrency(avgAnnualPenalty)} a year in ${penaltyYearsText} with a penalty`,
          formula: 'Sum of all early withdrawal penalties across retirement years',
          details: (
            <>
              <p>Penalties on withdrawals from traditional accounts before age 59½.</p>
              <ul className="space-y-0.5 pl-3">
                <li>Total penalties: {formatCurrency(lifetimePenalties)}</li>
                <li>Years with a penalty: {penaltyYears}</li>
                {penaltyYears > 1 && (
                  <li>Average a year in {penaltyYearsText} with a penalty: {formatCurrency(avgAnnualPenalty)}</li>
                )}
              </ul>
              <p>Delaying retirement or drawing from penalty-free accounts first would reduce these costs.</p>
            </>
          ),
        } satisfies Tile]
      : []),
  ];

  // A figure can disappear while selected (penalties drop to zero after an
  // input change); clear the selection so the lens and details close with it.
  if (openTile && !tiles.some(t => t.id === openTile)) setOpenTile(null);

  const activeTile = tiles.find(t => t.id === shownTile);

  // Four figures sit in one row; a fifth (penalties) splits 3 + 2 until there
  // is room for all five.
  const columns = tiles.length > 4 ? 'grid-cols-2 md:grid-cols-3 xl:grid-cols-5' : 'grid-cols-2 md:grid-cols-4';

  // Timeline milestones: income that starts during the plan, plus the age
  // required minimum withdrawals begin if any traditional account exists.
  const events: TimelineEvent[] = incomeStreams.map(s => ({ age: s.startAge, label: s.name }));
  if (isCanada && (profile.socialSecurityBenefit ?? 0) > 0) {
    events.push({ age: profile.socialSecurityStartAge || 65, label: 'CPP' });
  }
  // An unset OAS amount is the full pension, which the engine pays.
  if (isCanada && (profile.secondaryBenefitAmount === undefined || profile.secondaryBenefitAmount > 0)) {
    events.push({ age: profile.secondaryBenefitStartAge || 65, label: 'OAS' });
  }
  if (accounts.some(a => countryConfig.isTraditionalAccount(a.type))) {
    events.push({
      age: countryConfig.getRMDStartAge(currentCalendarYear() - profile.currentAge),
      label: isCanada ? 'RRIF minimums begin' : 'RMDs begin',
    });
  }
  // Accounts that stop taking contributions before retirement (a spouse who
  // stops working first). One milestone per age.
  const endingByAge = new Map<number, Account[]>();
  accounts.forEach(account => {
    const age = account.contributionEndAge;
    if (age === undefined || age <= profile.currentAge || age >= retireAge) return;
    endingByAge.set(age, [...(endingByAge.get(age) ?? []), account]);
  });
  endingByAge.forEach((ending, age) => {
    events.push({
      age,
      label: ending.every(a => isSpouseAccount(a, couple)) ? 'Spouse stops contributing' : 'Contributions end',
    });
  });

  const showNominal = differs(totalAtRetirement, portfolio);

  return (
    <div className="space-y-7">
      {hasInvalidAges && <AgesCallout profile={profile} />}

      {/* At retirement: the headline figure, typeset in full on the page */}
      <section aria-label={alreadyRetired ? 'Today' : 'At retirement'}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <div className="min-w-0">
            <p className="type-label">
              {alreadyRetired ? 'Portfolio today' : 'Portfolio at retirement'}, age {retireAge}
            </p>
            <p className="type-display text-ink mt-2.5">
              {formatCurrency(portfolio)}
            </p>
            {changes && <p className={`num text-sm mt-2 ${changeClass(changes.portfolio)}`}>{changes.portfolio}</p>}
          </div>
          <p className="text-sm text-ink-2">
            All figures in today's dollars
            {showNominal && (
              <>
                {' '}(<span className="num">{formatCurrency(totalAtRetirement)}</span> in {retirementDollars})
              </>
            )}
          </p>
        </div>

        {showNeeded && (
          <p className="text-sm text-ink-2 mt-3">
            Needed for your spending:{' '}
            <span className="num font-semibold text-ink">{formatCurrency(needed)}</span>
            <span aria-hidden="true"> · </span>
            <span className={`num font-semibold ${surplusClass}`}>{surplusText}</span>
          </p>
        )}

        {groups.length > 0 && (
          <div className="flex gap-[3px] h-1.5 mt-5 mb-2.5" aria-hidden="true">
            {groups.map(g => (
              <span key={g.id} className="rounded-[3px] min-w-[6px]" style={{ flexGrow: g.amount, backgroundColor: g.color }} />
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm text-ink-2">
          {groups.map(g => (
            <span key={g.id} className="flex items-baseline">
              <span className="w-2 h-2 rounded-full shrink-0 mr-2 relative -top-px" style={{ backgroundColor: g.color }} aria-hidden="true" />
              {g.label}
              <span className="num font-medium text-ink ml-2">{formatCurrency(g.amount)}</span>
              <span className="num text-caption text-ink-3 ml-1.5">{Math.round(g.share * 100)}%</span>
            </span>
          ))}
          <button
            type="button"
            {...tap('hero', () => setHeroOpen(open => !open))}
            aria-expanded={heroOpen}
            aria-controls={heroDetailsId}
            className="no-print ml-auto pointer-coarse:py-3 pointer-coarse:-my-3 text-ui text-ink-2 hover:text-ink underline-offset-4 hover:underline"
          >
            {heroOpen ? 'Hide calculation' : 'How this is calculated'}
          </button>
        </div>

        <Collapse open={heroOpen} id={heroDetailsId}>
          <div className="pt-3 max-w-[64ch]">
            <Derivation
              formula={
                alreadyRetired
                  ? 'Sum of all account balances today'
                  : `Sum of all account balances after ${yearsToRetirement} ${yearsToRetirement === 1 ? 'year' : 'years'} of growth`
              }
            >
              <ul className="space-y-0.5">
                {groups.map(g => (
                  <li key={g.id}>
                    {g.label}: {formatCurrency(g.amount)}
                    {showNominal && <> ({formatCurrency(g.nominal)} in {retirementDollars})</>}. {g.description}.
                  </li>
                ))}
              </ul>
              {showNominal && (
                <p>
                  The balances add up to {formatCurrency(totalAtRetirement)} in {retirementDollars}. Taking out{' '}
                  {yearsToRetirement} {yearsToRetirement === 1 ? 'year' : 'years'} of {formatPercent(inflationRate)}{' '}
                  inflation leaves {formatCurrency(portfolio)} of today's buying power.
                </p>
              )}
              {showNeeded && (
                <p>
                  Needed: the smallest portfolio, with the same mix of accounts, whose withdrawals cover your
                  spending and the tax on them every year to age {profile.lifeExpectancy}, after income streams
                  and benefits. It comes from rerunning the retirement simulation, so it includes taxes, required
                  minimum withdrawals and when each account can be drawn.
                </p>
              )}
            </Derivation>
          </div>
        </Collapse>
      </section>

      {!noRetirement && (
        <>
          {/* During retirement: a ruled table of key figures; a glass lens marks the selected one */}
          <section aria-label="During retirement">
            <div className="key-figures">
              {lens && (
                <span
                  aria-hidden="true"
                  className="key-figure-lens glass"
                  data-open={openTile ? true : undefined}
                  style={{
                    left: lens.left,
                    top: lens.top,
                    right: lens.right,
                    bottom: lens.bottom,
                    transition: [
                      ...(animate
                        ? [
                            lensEdgeTransition('left', lens.atLeft),
                            lensEdgeTransition('top', lens.atTop),
                            lensEdgeTransition('right', lens.atRight),
                            lensEdgeTransition('bottom', lens.atBottom),
                          ]
                        : []),
                      LENS_APPEAR_TRANSITION,
                    ].join(', '),
                  }}
                />
              )}
              <div ref={tableRef} className={`key-figures-grid ${columns}`}>
                {tiles.map(tile => {
                  const isOpen = tile.id === openTile;
                  return (
                    <button
                      key={tile.id}
                      ref={el => {
                        if (el) cellRefs.current.set(tile.id, el);
                        else cellRefs.current.delete(tile.id);
                      }}
                      type="button"
                      {...tap(tile.id, () => selectTile(isOpen ? null : tile.id))}
                      aria-expanded={isOpen}
                      aria-controls={tileDetailsId}
                      className={`key-figure group grid grid-rows-subgrid ${changes ? 'row-span-4' : 'row-span-3'} content-start px-4 sm:px-5 pt-4 pb-3.5`}
                    >
                      <span className="block type-label transition-colors group-hover:text-ink">
                        {tile.label}
                      </span>
                      <span
                        className={`block type-figure mt-2.5 mb-1 ${tile.valueClassName ?? 'text-ink'}`}
                        title={tile.fullValue}
                      >
                        {tile.value}
                        <span className="sr-only"> ({tile.fullValue})</span>
                      </span>
                      <span className={`block num text-caption ${tile.noteClassName ?? 'text-ink-2'}`}>{tile.note}</span>
                      {tile.change && (
                        <span className={`block num text-caption mt-1 ${changeClass(tile.change)}`}>{tile.change}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {changes && onCompare && (
              <p className="no-print text-ui mt-3">
                <button
                  type="button"
                  onClick={onCompare}
                  className="pointer-coarse:py-3 pointer-coarse:-my-3 text-ink-2 hover:text-ink underline underline-offset-4"
                >
                  Compare with the saved plan
                </button>
              </p>
            )}

            <Collapse open={openTile !== null} id={tileDetailsId}>
              {activeTile && (
                <div key={activeTile.id} className="fade-in pt-3.5 pl-4 sm:pl-5 max-w-[64ch]">
                  <div className="flex items-baseline gap-3 mb-1">
                    <h4 className="type-heading">{activeTile.label}</h4>
                    <span className="num text-body text-ink-2">{activeTile.fullValue}</span>
                  </div>
                  <Derivation formula={activeTile.formula}>{activeTile.details}</Derivation>
                </div>
              )}
            </Collapse>
          </section>

          <RetirementTimeline
            currentAge={profile.currentAge}
            retirementAge={retireAge}
            lifeExpectancy={profile.lifeExpectancy}
            depletionAge={depletesEarly ? portfolioDepletionAge! : undefined}
            events={events}
          />
        </>
      )}

      {depletesEarly && (
        <Callout tone="bad" title="Your portfolio runs out early">
          It's projected to run out at age {portfolioDepletionAge}, {yearsShortText} before your planned life
          expectancy. What would make it last is worked out below.
        </Callout>
      )}
    </div>
  );
}
