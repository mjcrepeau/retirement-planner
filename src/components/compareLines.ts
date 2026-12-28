import { CHART_COLORS } from '../utils/constants';

/**
 * How each compared plan is drawn, by position. The dashes tell the lines
 * apart without colour.
 */
export const COMPARE_LINES: { color: string; dash?: string }[] = [
  { color: CHART_COLORS.pretax },
  { color: CHART_COLORS.taxable, dash: '9 4' },
  { color: CHART_COLORS.pension, dash: '2 4' },
];
