/** Whole-dollar currency, e.g. "$4,335,309". */
export function formatCurrency(value: number, currency: string = 'USD'): string {
  return new Intl.NumberFormat(currency === 'CAD' ? 'en-CA' : 'en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}

/**
 * Short currency for space-constrained summary tiles: "$950", "$14.5k",
 * "$173.4k", "$1.44M". Thousands keep one decimal; millions, billions and
 * trillions two. A value that would round up to the next unit is shown in
 * that unit, so 999,960 reads "$1.00M" rather than "$1000.0k". Past the
 * trillions the count of trillions is grouped: "$1,250T".
 */
export function formatCompactCurrency(value: number): string {
  if (!Number.isFinite(value)) return '–';
  const abs = Math.abs(value);
  // No "-$0" for tiny negatives that round away.
  const sign = value < 0 && Math.round(abs) > 0 ? '-' : '';

  if (Math.round(abs) < 1000) return `${sign}$${Math.round(abs)}`;
  if (Number((abs / 1e3).toFixed(1)) < 1000) return `${sign}$${(abs / 1e3).toFixed(1)}k`;
  if (Number((abs / 1e6).toFixed(2)) < 1000) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (Number((abs / 1e9).toFixed(2)) < 1000) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (Number((abs / 1e12).toFixed(2)) < 1000) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  return `${sign}$${Math.round(abs / 1e12).toLocaleString('en-US')}T`;
}

/** Axis units, largest first. */
const AXIS_UNITS: [number, string][] = [
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'k'],
];

/**
 * Axis tick labels: the compact form with no forced decimals, so a run of
 * ticks reads "$0, $2M, $4M, $6M" or "$0, $150k, $300k". Values are expected
 * to be round numbers from `niceTicks`; anything else keeps one decimal
 * (below $1,000, whole dollars). As in `formatCompactCurrency`, a value that
 * rounds up to the next unit is shown in it: 999,960 reads "$1M".
 */
export function formatAxisCurrency(value: number): string {
  if (!Number.isFinite(value)) return '–';
  const abs = Math.abs(value);
  // No "-$0" for tiny negatives that round away.
  const sign = value < 0 && Math.round(abs) > 0 ? '-' : '';
  const oneDecimal = (n: number) => Number(n.toFixed(1));

  if (Math.round(abs) < 1000) return `${sign}$${Math.round(abs)}`;
  for (let i = AXIS_UNITS.length - 1; i >= 0; i--) {
    const [size, unit] = AXIS_UNITS[i];
    const scaled = oneDecimal(abs / size);
    // Rounds up to 1000 of this unit: try the next one (the top unit keeps it).
    if (scaled < 1000 || i === 0) return `${sign}$${scaled.toLocaleString('en-US')}${unit}`;
  }
  return `${sign}$${Math.round(abs)}`;
}

/**
 * A round axis scale for a chart whose data runs from zero to `max`: the
 * step is 1, 2, 2.5 or 5 × 10ⁿ (2.5 only when it is a whole number of
 * `minStep`s, so a small scale steps 0, 5, 10 rather than 0, 2.5, 5, whose
 * labels would round to "$3" and "$8"), the top tick is the first step at or above
 * `max`, and the ticks are every step from zero. Recharts' own "nice" domain
 * is not applied consistently across chart types (a composed chart with two
 * axes ends up with ticks at raw quarters of the data maximum), so every
 * chart sets its domain and ticks explicitly from this.
 *
 * The step never drops below `minStep` (a whole dollar by default), so a
 * near-zero series doesn't get fractional ticks that format to repeated
 * labels like "$0, $1, $1, $2".
 */
export function niceTicks(max: number, count = 4, minStep = 1): { domain: [number, number]; ticks: number[] } {
  if (!Number.isFinite(max) || !(max > 0)) return { domain: [0, minStep], ticks: [0, minStep] };
  const rough = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const residual = rough / magnitude;
  const quarterStepIsWhole = Number.isInteger(Number(((2.5 * magnitude) / minStep).toFixed(10)));
  const factor =
    residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 2.5 && quarterStepIsWhole ? 2.5 : residual <= 5 ? 5 : 10;
  const step = Math.max(minStep, factor * magnitude);
  // Number of steps to reach `max`; the tolerance absorbs float residue so a
  // max that is already a whole number of steps doesn't gain an extra one.
  const steps = Math.max(1, Math.ceil(max / step - 1e-9));
  const ticks = Array.from({ length: steps + 1 }, (_, i) => Number((i * step).toFixed(10)));
  return { domain: [0, ticks[steps]], ticks };
}

/** "2026-07-29", the calendar day where the reader is (`toISOString` gives UTC's). */
export function localDateStamp(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
