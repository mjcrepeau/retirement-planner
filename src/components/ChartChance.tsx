import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AGE_AXIS_PROPS, AXIS_PROPS, CHART_HEIGHT, CHART_THEME, LINE_CURSOR, TOOLTIP_CLASS } from './chartTheme';
import type { AgeChance } from '../utils/riskModel';
import { formatChance } from '../utils/riskText';

interface ChartChanceProps {
  data: AgeChance[];
  /** What an age on the axis means, for the tooltip: "Retire at 62". */
  ageLabel: (age: number) => string;
  /** Age marked with a vertical line: the plan's retirement age. */
  plannedAge?: number;
}

interface ChanceTooltipProps {
  active?: boolean;
  payload?: { value: number }[];
  label?: number;
  ageLabel: (age: number) => string;
}

function ChanceTooltip({ active, payload, label, ageLabel }: ChanceTooltipProps) {
  if (!active || !payload?.length || label === undefined) return null;
  return (
    <div className={TOOLTIP_CLASS}>
      <p className="text-caption text-ink-2 mb-1.5">{ageLabel(label)}</p>
      <div className="flex justify-between gap-4">
        <span>Chance it lasts</span>
        <span className="num">{formatChance(payload[0].value)}</span>
      </div>
    </div>
  );
}

const PERCENT_TICKS = [0, 0.25, 0.5, 0.75, 1];

/** A chance (0–100%) by age. */
export function ChartChance({ data, ageLabel, plannedAge }: ChartChanceProps) {
  return (
    <div className="w-full h-80 touch-pan-y">
      <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
        <LineChart data={data} margin={{ top: 24, right: 30, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={CHART_THEME.grid} />
          <XAxis dataKey="age" {...AGE_AXIS_PROPS} />
          <YAxis
            {...AXIS_PROPS}
            domain={[0, 1]}
            ticks={PERCENT_TICKS}
            tickFormatter={(value: number) => `${Math.round(value * 100)}%`}
            width={58}
          />
          <Tooltip content={<ChanceTooltip ageLabel={ageLabel} />} cursor={LINE_CURSOR} />
          {plannedAge !== undefined && (
            <ReferenceLine
              x={plannedAge}
              stroke="var(--ink-3)"
              strokeDasharray="4 4"
              label={{ value: 'Your plan', position: 'top', fill: CHART_THEME.tick, fontSize: 12 }}
            />
          )}
          <Line
            type="monotone"
            dataKey="chance"
            stroke="var(--focus)"
            strokeWidth={2}
            dot={{ r: 3, fill: 'var(--focus)', strokeWidth: 0 }}
            activeDot={{ r: 5, fill: 'var(--focus)', strokeWidth: 0 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
