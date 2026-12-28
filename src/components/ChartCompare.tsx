import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AGE_AXIS_PROPS, CHART_HEIGHT, CHART_THEME, LEGEND_PROPS, LINE_CURSOR, TOOLTIP_CLASS, currencyAxisProps } from './chartTheme';
import { COMPARE_LINES } from './compareLines';
import type { BalancePoint } from '../utils/planCompare';
import { formatCurrency } from '../utils/format';

interface ChartCompareProps {
  plans: { name: string; balances: BalancePoint[] }[];
}

interface CompareTooltipProps {
  active?: boolean;
  payload?: { name: string; value: number; color: string }[];
  label?: number;
}

function CompareTooltip({ active, payload, label }: CompareTooltipProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className={TOOLTIP_CLASS}>
      <p className="text-caption text-ink-2 mb-1.5">Age {label}</p>
      {payload.map((entry, i) => (
        <div key={i} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: entry.color }} aria-hidden="true" />
            <span className="truncate max-w-[12rem]">{entry.name}</span>
          </span>
          <span className="num">{formatCurrency(entry.value)}</span>
        </div>
      ))}
    </div>
  );
}

/** Each plan's total balance by age, in today's dollars. */
export function ChartCompare({ plans }: ChartCompareProps) {
  const byAge = new Map<number, Record<string, number>>();
  plans.forEach(({ balances }, i) => {
    for (const { age, balance } of balances) byAge.set(age, { ...(byAge.get(age) ?? { age }), [`plan${i}`]: balance });
  });
  const data = [...byAge.values()].sort((a, b) => a.age - b.age);
  const max = Math.max(0, ...plans.flatMap(plan => plan.balances.map(point => point.balance)));

  return (
    <div className="w-full h-80 touch-pan-y">
      <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
        <LineChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={CHART_THEME.grid} />
          <XAxis dataKey="age" {...AGE_AXIS_PROPS} />
          <YAxis {...currencyAxisProps(max)} />
          <Tooltip content={<CompareTooltip />} cursor={LINE_CURSOR} />
          <Legend
            {...LEGEND_PROPS}
            iconType="plainline"
            iconSize={22}
            itemSorter={null}
            formatter={value => <span style={{ color: CHART_THEME.legend }}>{value}</span>}
          />
          {plans.map((plan, i) => (
            <Line
              key={i}
              type="monotone"
              dataKey={`plan${i}`}
              name={plan.name}
              stroke={COMPARE_LINES[i].color}
              strokeDasharray={COMPARE_LINES[i].dash}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 5, fill: COMPARE_LINES[i].color, strokeWidth: 0 }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
