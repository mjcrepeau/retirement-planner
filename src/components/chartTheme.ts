/**
 * Shared Recharts styling. Every value is a CSS variable from index.css, so
 * charts follow light/dark mode without re-rendering or an isDarkMode prop.
 */
import { formatAxisCurrency, niceTicks } from '../utils/format';

export const CHART_THEME = {
  grid: 'var(--hair)',
  axis: 'var(--hair-strong)',
  tick: 'var(--ink-2)',
  legend: 'var(--ink-2)',
  /** Fill behind slice labels and between pie segments: the page itself. */
  paper: 'var(--paper)',
};

/** Spread onto XAxis/YAxis: tabular sans tick figures, a hairline axis, no tick marks. */
export const AXIS_PROPS = {
  tick: { fontSize: 12, fill: CHART_THEME.tick, fontFamily: 'var(--font-sans)', fontVariantNumeric: 'tabular-nums' },
  tickLine: false,
  stroke: CHART_THEME.axis,
};

/** Spread onto an age XAxis: when labels are left out, every nth is kept, evenly. */
export const AGE_AXIS_PROPS = { ...AXIS_PROPS, interval: 'equidistantPreserveStart' as const };

/**
 * Spread onto a currency YAxis: a round scale from `niceTicks` with the
 * compact "$2M" / "$150k" labels, matching the key figures. Pass the largest
 * stacked total the axis must reach.
 */
export function currencyAxisProps(max: number) {
  const { domain, ticks } = niceTicks(max);
  return { ...AXIS_PROPS, domain, ticks, tickFormatter: formatAxisCurrency, width: 58 };
}

/** Spread onto Legend: caption-size labels on the paper, small round swatches. */
export const LEGEND_PROPS = {
  iconType: 'circle' as const,
  iconSize: 8,
  wrapperStyle: {
    fontFamily: 'var(--font-sans)',
    fontSize: 13,
    color: CHART_THEME.legend,
    paddingTop: 10,
  },
};

/** Hover cursor for line/area charts: a thin vertical rule. */
export const LINE_CURSOR = { stroke: 'var(--ink-3)', strokeWidth: 1 };

/** Hover cursor for bar charts: a faint column wash. */
export const BAR_CURSOR = { fill: 'var(--hover)' };

/** Floating tooltip surface: frosted glass so values stay legible over the plot. */
export const TOOLTIP_CLASS = 'glass glass-strong rounded-[14px] px-3.5 py-2.5 text-sm text-ink min-w-[12rem]';

/**
 * Heights of the charts' plot areas, in px (the wrappers' h-80 and h-52).
 * ResponsiveContainer is given the number rather than "100%": it renders
 * once before it has measured its box, and with no positive dimension known
 * it logs "width(-1) and height(-1) of chart should be greater than 0" for
 * every chart on the page. A fixed height leaves only the width to measure.
 */
export const CHART_HEIGHT = 320;
export const PIE_CHART_HEIGHT = 208;
