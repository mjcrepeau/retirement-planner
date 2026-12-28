import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  ReferenceLine,
} from 'recharts';
import { AGE_AXIS_PROPS, BAR_CURSOR, CHART_THEME, TOOLTIP_CLASS, LEGEND_PROPS, currencyAxisProps, CHART_HEIGHT } from './chartTheme';
import { RetirementResult, IncomeStream } from '../types';
import { CHART_COLORS } from '../utils/constants';
import { useCountry } from '../contexts/CountryContext';

interface ChartIncomeProps {
  result: RetirementResult;
  incomeStreams?: IncomeStream[];
  /**
   * Recharts reveals series by animating a clip path from zero width. The
   * print report is captured moments after mount, so animation must be off
   * or the chart prints blank.
   */
  animate?: boolean;
}

// Income bands besides withdrawals, in stacking order.
const INCOME_KEYS = ['governmentBenefits', 'socialSecurity', 'pension', 'otherIncome', 'taxFreeIncome'];

function formatTooltipValue(value: number, currency: string = 'USD'): string {
  return new Intl.NumberFormat(currency === 'CAD' ? 'en-CA' : 'en-US', {
    style: 'currency',
    currency: currency,
    maximumFractionDigits: 0,
  }).format(value);
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ name: string; value: number; color: string; dataKey: string }>;
  label?: number;
  result: RetirementResult;
  currency: string;
}

function CustomTooltip({ active, payload, label, result, currency }: CustomTooltipProps) {
  if (!active || !payload) return null;

  const yearData = result.yearlyWithdrawals.find(y => y.age === label);
  if (!yearData) return null;

  return (
    <div className={TOOLTIP_CLASS}>
      <p className="text-caption text-ink-2 mb-1.5">Age {label}</p>
      <div className="space-y-1 text-sm">
        <div className="flex justify-between gap-4">
          <span style={{ color: CHART_COLORS.pretax }}>Withdrawals</span>
          <span className="num text-ink">{formatTooltipValue(yearData.totalWithdrawal, currency)}</span>
        </div>
        {payload?.filter(p => INCOME_KEYS.includes(p.dataKey) && p.value > 0).map(p => (
          <div key={p.dataKey} className="flex justify-between gap-4">
            <span style={{ color: p.color }}>{p.name}</span>
            <span className="num text-ink">{formatTooltipValue(p.value, currency)}</span>
          </div>
        ))}
        <div className="flex justify-between gap-4 border-t border-hair pt-1 mt-1">
          <span className="text-ink-2">Gross income</span>
          <span className="num text-ink">{formatTooltipValue(yearData.grossIncome, currency)}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span style={{ color: CHART_COLORS.tax }}>Taxes</span>
          <span className="num text-bad">
            −{formatTooltipValue(yearData.totalTax, currency)}
            {yearData.totalPenalties > 0 && (
              <span className="text-caption"> (includes {formatTooltipValue(yearData.totalPenalties, currency)} penalties)</span>
            )}
          </span>
        </div>
        <div className="border-t border-hair mt-2 pt-2 flex justify-between gap-4 font-medium">
          <span style={{ color: CHART_COLORS.spending }}>After-tax income</span>
          <span className="num text-ink">{formatTooltipValue(yearData.afterTaxIncome, currency)}</span>
        </div>
        {yearData.reinvestedAmount > 0 && (
          <div className="flex justify-between gap-4">
            <span className="text-ink-2">Of which reinvested</span>
            <span className="num text-ink">{formatTooltipValue(yearData.reinvestedAmount, currency)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function ChartIncome({ result, incomeStreams = [], animate = true }: ChartIncomeProps) {
  const { country } = useCountry();
  const isCanada = country === 'CA';
  const currency = isCanada ? 'CAD' : 'USD';

  // Which bands have data. CPP/OAS (Canada's benefits, entered in Personal
  // profile) and Social Security streams are separate bands, so a Canadian
  // with a US Social Security stream sees each under its own name.
  const hasGovernmentBenefits = isCanada && result.yearlyWithdrawals.some(y => y.governmentBenefitIncome > 0);
  const hasSocialSecurityStreams = incomeStreams.some(s => s.taxTreatment === 'social_security');
  const hasPensionStreams = incomeStreams.some(s => s.taxTreatment === 'fully_taxable');
  const hasOtherIncomeStreams = incomeStreams.some(s => s.taxTreatment === 'other_income');
  const hasTaxFreeStreams = incomeStreams.some(s => s.taxTreatment === 'tax_free');

  // Gross income as stacked bars by source; after-tax income and taxes as lines.
  const chartData = result.yearlyWithdrawals.map(year => {
    let ssIncome = 0;
    let pensionIncome = 0;
    let otherIncome = 0;
    let taxFreeIncome = 0;

    // Group each stream's income (as the engine computed it) by tax treatment
    for (const stream of incomeStreams) {
      const streamAmount = year.incomeByStream[stream.id] ?? 0;
      switch (stream.taxTreatment) {
        case 'social_security': ssIncome += streamAmount; break;
        case 'fully_taxable': pensionIncome += streamAmount; break;
        case 'other_income': otherIncome += streamAmount; break;
        case 'tax_free': taxFreeIncome += streamAmount; break;
      }
    }

    return {
      age: year.age,
      withdrawals: year.totalWithdrawal,
      governmentBenefits: year.governmentBenefitIncome,
      socialSecurity: ssIncome,
      pension: pensionIncome,
      otherIncome: otherIncome,
      taxFreeIncome: taxFreeIncome,
      taxes: year.totalTax,
      afterTax: year.afterTaxIncome,
      gross: year.grossIncome,
    };
  });

  return (
    <div className="w-full h-80 touch-pan-y">
      <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
        <ComposedChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={CHART_THEME.grid} />
          <XAxis
            dataKey="age"
            {...AGE_AXIS_PROPS}
          />
          <YAxis {...currencyAxisProps(Math.max(...chartData.map(d => d.gross)))} />
          <Tooltip content={<CustomTooltip result={result} currency={currency} />} cursor={BAR_CURSOR} />
          <Legend
            {...LEGEND_PROPS}
            formatter={(value) => <span style={{ color: CHART_THEME.legend }}>{value}</span>}
          />
          <ReferenceLine y={0} stroke={CHART_THEME.axis} />
          {/* Gross income components - stacked bars */}
          <Bar
            isAnimationActive={animate}
            dataKey="withdrawals"
            name="Withdrawals"
            stackId="income"
            fill={CHART_COLORS.pretax}
            fillOpacity={0.85}
          />
          {hasGovernmentBenefits && (
            <Bar
              isAnimationActive={animate}
              dataKey="governmentBenefits"
              name="CPP/OAS"
              stackId="income"
              fill={CHART_COLORS.socialSecurity}
              fillOpacity={0.85}
            />
          )}
          {(hasSocialSecurityStreams || !isCanada) && (
            <Bar
              isAnimationActive={animate}
              dataKey="socialSecurity"
              name="Social Security"
              stackId="income"
              // In Canada the benefits' colour is CPP/OAS's.
              fill={isCanada ? CHART_COLORS.locked : CHART_COLORS.socialSecurity}
              fillOpacity={0.85}
            />
          )}
          {hasPensionStreams && (
            <Bar
              isAnimationActive={animate}
              dataKey="pension"
              name="Pension"
              stackId="income"
              fill={CHART_COLORS.pension}
              fillOpacity={0.85}
            />
          )}
          {hasOtherIncomeStreams && (
            <Bar
              isAnimationActive={animate}
              dataKey="otherIncome"
              name="Other income"
              stackId="income"
              fill={CHART_COLORS.otherIncome}
              fillOpacity={0.85}
            />
          )}
          {hasTaxFreeStreams && (
            <Bar
              isAnimationActive={animate}
              dataKey="taxFreeIncome"
              name="Tax-free income"
              stackId="income"
              fill={CHART_COLORS.taxFreeIncome}
              fillOpacity={0.85}
            />
          )}
          {/* After-tax income line - the key metric */}
          <Line
            isAnimationActive={animate}
            type="monotone"
            dataKey="afterTax"
            name="After-tax income"
            stroke={CHART_COLORS.spending}
            strokeWidth={3}
            dot={false}
          />
          {/* Taxes as a separate line for reference */}
          <Line
            isAnimationActive={animate}
            type="monotone"
            dataKey="taxes"
            name="Taxes paid"
            stroke={CHART_COLORS.tax}
            strokeWidth={2}
            strokeDasharray="5 5"
            dot={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
