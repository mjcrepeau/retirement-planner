import { useId } from 'react';
import type { Assumptions, MarketSwings, Profile } from '../types';
import type { CountryCode } from '../countries';
import { useRiskProgress, type RiskProgress, type RiskState } from '../hooks/useRisk';
import { useRetained } from '../hooks/useRetained';
import { DEFAULT_MARKET_SWINGS, MARKET_SWINGS, SIMULATION_COUNT, usualReturns, type AgeChance, type RiskResult } from '../utils/riskModel';
import { chancePhrase, describeRiskAges, describeSensitivity } from '../utils/riskText';
import { activeSpendingSteps, spendsAmount } from '../utils/spending';
import { effectiveRetirementAge } from '../utils/projections';
import { AgesCallout } from './AgesCallout';
import { ChartChance } from './ChartChance';
import { Figure } from './Figure';
import { NextStepButton } from './NextStepButton';
import { NumberInput } from './NumberInput';
import { SegmentedControl } from './SegmentedControl';

const SWING_OPTIONS = (['low', 'medium', 'high'] as const).map(id => ({ id, label: MARKET_SWINGS[id].label }));

const formatDollars = (value: number) => `$${Math.round(value).toLocaleString('en-US')}`;

const formatReturn = (value: number) => `${Math.round(value * 100)}%`.replace('-', '−');

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "About an 85% chance your money lasts to age 90 if you retire at 65, spending $70,000 a year." */
function chanceSentence(result: RiskResult, profile: Profile, spending: number, spendingChanges: boolean): string {
  const retiring = profile.retirementAge > profile.currentAge ? ` if you retire at ${profile.retirementAge}` : '';
  const starting = spendingChanges ? ' to start' : '';
  return `${capitalize(chancePhrase(result.chance))} your money lasts to age ${profile.lifeExpectancy}${retiring}, spending ${formatDollars(spending)} a year${starting}.`;
}

interface RiskModelingProps {
  risk: RiskState;
  progress: RiskProgress;
  profile: Profile;
  /** The plan as entered: this tab's two settings are saved with it. */
  assumptions: Assumptions;
  onAssumptionsChange: (update: (previous: Assumptions) => Assumptions) => void;
  /** Yearly spending tested, in today's dollars after tax. */
  spending: number;
  /** Return in retirement in the return scenario shown. */
  retirementReturn: number;
  country: CountryCode;
}

/** Fills as each retirement age finishes: on a phone they take several seconds. */
function ProgressBar({ progress }: { progress: RiskProgress }) {
  const percent = Math.round(useRiskProgress(progress) * 100);
  return (
    <div className="flex items-center gap-4">
      <p className="text-ui text-ink-2 shrink-0">Testing other retirement ages…</p>
      <div
        role="progressbar"
        aria-label="Testing other retirement ages"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 flex-1 max-w-80 rounded-full bg-well overflow-hidden"
      >
        {/* Never quite empty, so it reads as a bar from the start. */}
        <div
          className="h-full w-full rounded-full bg-focus origin-left transition-transform duration-700 ease-out"
          style={{ transform: `scaleX(${Math.max(4, percent) / 100})` }}
        />
      </div>
    </div>
  );
}

/** The Risk tab: how likely the money is to last when returns vary from year to year. */
export function RiskModeling({ risk, progress, profile, assumptions, onAssumptionsChange, spending, retirementReturn, country }: RiskModelingProps) {
  const spendingId = useId();
  const result = risk.status === 'ready' ? risk.result : null;
  // The last complete results stay, dimmed, while new ones run, so changing a
  // setting doesn't fold the page up and open it again.
  const complete = result?.ages && result.lowerReturnsChance !== null ? result : null;
  const shown = useRetained(complete);
  const figures = risk.status === 'ready' || risk.status === 'running' ? shown : null;
  if (profile.lifeExpectancy <= effectiveRetirementAge(profile)) return <AgesCallout profile={profile} />;

  const amountMode = spendsAmount(assumptions);
  const swings = assumptions.marketSwings ?? DEFAULT_MARKET_SWINGS;
  const { like } = MARKET_SWINGS[swings];
  const usual = usualReturns(retirementReturn, swings);
  const hasSteps = amountMode && activeSpendingSteps(assumptions, profile.retirementAge).length > 0;

  return (
    <>
      <Figure
        title="Risk modeling"
        caption={`From ${SIMULATION_COUNT.toLocaleString('en-US')} simulated market histories, each year's return varying around the ones in your plan. An estimate, to the nearest 5%. It assumes you never cut spending after a bad year, which most people would.`}
      >
        {/* Two lines on a phone, held while the one-line "Running…" shows. */}
        <p className="num text-body text-ink max-w-[72ch] mb-6 max-sm:min-h-[2lh]" aria-live="polite">
          {result
            ? chanceSentence(result, profile, spending, hasSteps)
            : risk.status === 'failed'
              ? 'The simulations could not run in this browser.'
              : risk.status === 'none'
                ? amountMode
                  ? 'Enter what you plan to spend, under Economic assumptions, to see how likely it is to last.'
                  : 'Enter the spending to test, below, to see how likely it is to last.'
                : 'Running the simulations…'}
        </p>
        <div className="grid gap-x-10 gap-y-5 sm:grid-cols-2 no-print">
          <div>
            <p className="field-label">Market swings</p>
            <SegmentedControl<MarketSwings>
              options={SWING_OPTIONS}
              value={swings}
              onChange={id => onAssumptionsChange(previous => ({ ...previous, marketSwings: id }))}
              label="Market swings"
              size="sm"
            />
            <p className="field-hint">
              Like {like}. In retirement, about two years in three would return between {formatReturn(usual.low)} and{' '}
              {formatReturn(usual.high)}.
            </p>
          </div>
          {!amountMode && (
            <div>
              <label className="field-label" htmlFor={spendingId}>
                Spending to test (per year, today’s $)
              </label>
              <NumberInput
                id={spendingId}
                value={spending}
                onChange={value => onAssumptionsChange(previous => ({ ...previous, riskSpending: value }))}
                onClear={() => onAssumptionsChange(previous => ({ ...previous, riskSpending: undefined }))}
                min={0}
                className="field max-w-48"
              />
              <p className="field-hint">
                After tax.{' '}
                {assumptions.riskSpending === undefined
                  ? 'Starts as what your plan spends in its first year of retirement'
                  : 'Clear it to go back to what your plan spends'}
                {profile.retirementAge > profile.currentAge ? '; every retirement age is tested with the same amount.' : '.'}
              </p>
            </div>
          )}
        </div>
      </Figure>

      {figures?.ages ? (
        <div className="relative">
          {/* In the gap above the old figures, so nothing moves as it comes and goes. */}
          {!complete && figures.ages.length > 0 && (
            <div className="absolute inset-x-0 -top-9">
              <ProgressBar progress={progress} />
            </div>
          )}
          <div
            className={`space-y-12 transition-opacity duration-200 ${complete ? '' : 'opacity-35'}`}
            aria-busy={!complete}
          >
            {figures.ages.length > 0 ? (
              <RetirementAges ages={figures.ages} profile={profile} hasSteps={hasSteps} country={country} />
            ) : (
              <Figure
                title="How long your money lasts"
                caption="The chance your spending is still covered at each age."
              >
                <ChartChance data={figures.survival} ageLabel={age => `At age ${age}`} />
              </Figure>
            )}
            {figures.lowerReturnsChance !== null && (
              <Figure title="How sure this is">
                <p className="num text-body text-ink max-w-[72ch]">
                  {describeSensitivity(figures.chance, figures.lowerReturnsChance, profile.lifeExpectancy)}
                </p>
              </Figure>
            )}
          </div>
        </div>
      ) : (
        result && (
          <Figure title={result.ages ? 'How long your money lasts' : 'When you could retire'}>
            <ProgressBar progress={progress} />
          </Figure>
        )
      )}
    </>
  );
}

function RetirementAges({
  ages,
  profile,
  hasSteps,
  country,
}: {
  ages: AgeChance[];
  profile: Profile;
  hasSteps: boolean;
  country: CountryCode;
}) {
  const { rows, unreached } = describeRiskAges(ages, profile);
  return (
    <>
      <Figure title="When you could retire" caption={rows.length > 0 ? unreached : undefined}>
        {rows.length === 0 ? (
          <p className="num text-body text-ink max-w-[72ch]">{unreached}</p>
        ) : (
          <dl className="border-t-[1.5px] border-b border-rule divide-y divide-hair">
            {rows.map(row => (
              <div
                key={row.label}
                className="grid gap-x-4 gap-y-1 px-4 sm:px-5 py-3.5 sm:grid-cols-[10rem_8.5rem_minmax(0,1fr)] sm:items-baseline"
              >
                <dt className="num text-sm text-ink-2">{row.label}</dt>
                <dd className="num text-body font-semibold text-ink">{row.value}</dd>
                <dd className="num text-sm text-ink-2">{row.note}</dd>
              </div>
            ))}
          </dl>
        )}
      </Figure>

      <Figure
        title="Chance by retirement age"
        caption={`The chance your money lasts to age ${profile.lifeExpectancy} for each age you could retire, with the rest of the plan as entered. Retiring earlier can mean a smaller ${
          country === 'CA' ? 'CPP' : 'Social Security'
        } benefit${country === 'CA' ? '' : ' and paying for health insurance until 65'}, which this doesn't adjust for, so early ages may look better than they are.${
          hasSteps ? ' Each age uses only the spending changes dated after it.' : ''
        }`}
      >
        <ChartChance data={ages} ageLabel={age => `Retire at ${age}`} plannedAge={profile.retirementAge} />
      </Figure>
    </>
  );
}

/** The Summary's one line on risk, with the way to the tab. */
export function RiskSummary({
  risk,
  profile,
  assumptions,
  spending,
  onOpen,
}: Pick<RiskModelingProps, 'risk' | 'profile' | 'assumptions' | 'spending'> & { onOpen: () => void }) {
  if (risk.status === 'none' || risk.status === 'failed') return null;
  const hasSteps = spendsAmount(assumptions) && activeSpendingSteps(assumptions, profile.retirementAge).length > 0;
  return (
    <Figure title="If markets are bumpy" caption="An estimate from simulated markets, based on the returns in your plan.">
      <p className="num text-body text-ink max-w-[72ch]">
        {risk.status === 'ready' ? chanceSentence(risk.result, profile, spending, hasSteps) : 'Running the simulations…'}
      </p>
      <div className="mt-1.5">
        <NextStepButton onClick={onOpen}>See the risk by retirement age</NextStepButton>
      </div>
    </Figure>
  );
}
