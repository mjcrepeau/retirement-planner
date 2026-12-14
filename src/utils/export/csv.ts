import type { ExportCell, ExportColumnType, ExportMeta, ExportTable } from './types';
import { RETURN_SCENARIO_LABELS, describeAdjustment } from '../returnScenarios';

const CRLF = '\r\n';

/** Fields containing these need quoting per RFC 4180. */
const NEEDS_QUOTES = /[",\r\n]/;

/**
 * Leading characters that make a spreadsheet treat a cell as a formula.
 * Account and income-stream names are user-supplied (and can arrive from an
 * imported scenario file), so they get a leading apostrophe to neutralize them.
 * '-' is deliberately excluded: it would mangle ordinary names far more often
 * than it would prevent anything, and negative numbers are written unquoted.
 */
const FORMULA_PREFIX = /^[=+@\t\r]/;

/**
 * Plain decimal notation (never scientific), no grouping. Currency rounds to
 * cents; rates, factors and other numbers keep 10 decimals, which trims
 * float noise but is enough for the "Real = Nominal ÷ Inflation Factor" note
 * to reproduce the Real columns to the cent (6 would miss on a $5M balance).
 */
const CENTS = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 2 });
const PRECISE = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 10 });

function formatNumber(value: number, type: ExportColumnType | undefined): string {
  const text = (type === 'currency' ? CENTS : PRECISE).format(value);
  // A tiny negative rounds to "-0".
  return text === '-0' ? '0' : text;
}

function escapeField(value: ExportCell | undefined, type?: ExportColumnType): string {
  if (value === null || value === undefined) return '';

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    return formatNumber(value, type);
  }

  let text = value;
  if (FORMULA_PREFIX.test(text)) {
    text = `'${text}`;
  }
  if (NEEDS_QUOTES.test(text) || text !== text.trim()) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function row(fields: (ExportCell | undefined)[], types?: ExportColumnType[]): string {
  return fields.map((field, index) => escapeField(field, types?.[index])).join(',');
}

/**
 * Metadata emitted *after* the data, separated by a blank line, so the header
 * row stays the first line of the file and spreadsheets auto-detect it.
 */
function metaRows(title: string, meta: ExportMeta): string[] {
  const { profile, assumptions } = meta;
  const pct = (value: number) => `${(value * 100).toFixed(2)}%`;

  return [
    row(['# Retirement Planner export']),
    row(['# Table', title]),
    row(['# Generated', meta.generatedAt.toISOString().slice(0, 10)]),
    row(['# Country', meta.country]),
    row(['# Currency', meta.currency]),
    row([
      '# Dollars',
      'Nominal (future) dollars, except columns labelled "Real"',
    ]),
    row([
      '# Real dollars',
      `Nominal divided by the Inflation Factor column; expressed in ${meta.baseYear} dollars`,
    ]),
    row([
      '# Inflation factor',
      `(1 + inflation rate) ^ (age - current age)`,
    ]),
    row(['# Inflation rate', pct(assumptions.inflationRate)]),
    ...(assumptions.spendingMode === 'amount'
      ? [
          row(['# Spending', 'Amount per year in today\'s dollars, after tax']),
          row(['# Spending per year', assumptions.annualSpending ?? 0], ['text', 'currency']),
          ...[...(assumptions.spendingSteps ?? [])]
            .sort((a, b) => a.fromAge - b.fromAge)
            .map(step =>
              row([`# Spending from age ${step.fromAge}`, step.annualSpending], ['text', 'currency'])
            ),
        ]
      : [row(['# Safe withdrawal rate', pct(assumptions.safeWithdrawalRate)])]),
    row(['# Retirement return rate', pct(assumptions.retirementReturnRate)]),
    ...(assumptions.appliedReturnScenario
      ? [
          row([
            '# Return scenario',
            `${RETURN_SCENARIO_LABELS[assumptions.appliedReturnScenario.scenario]}: ${describeAdjustment(assumptions.appliedReturnScenario.adjustment).toLowerCase()} than entered (included in the rates above)`,
          ]),
        ]
      : []),
    row(['# Current age', profile.currentAge]),
    row(['# Retirement age', profile.retirementAge]),
    row(['# Life expectancy', profile.lifeExpectancy]),
    row([
      '# Note',
      'Tax brackets, deductions, and benefit thresholds are indexed to the inflation rate, as under current law, so deflated tax figures reflect constant real tax policy with no bracket creep. US Social Security taxation thresholds are the exception: they are frozen by law and not indexed.',
    ]),
    row([
      '# Disclaimer',
      'Estimates only. Consult a financial advisor for personalized advice.',
    ]),
  ];
}

/** Byte-order mark — without it Excel misreads UTF-8 accents in account names. */
const BOM = '\uFEFF';

/** Serialize a table to RFC 4180 CSV with a UTF-8 BOM (so Excel reads accents). */
export function toCsv(table: ExportTable): string {
  const keys = table.columns.map(column => column.key);
  const types = table.columns.map(column => column.type);

  const lines = [
    row(table.columns.map(column => column.label)),
    ...table.rows.map(dataRow => row(keys.map(key => dataRow[key]), types)),
  ];

  if (table.footer) {
    lines.push(row(keys.map(key => table.footer![key]), types));
  }

  lines.push('', ...metaRows(table.title, table.meta));

  return `${BOM}${lines.join(CRLF)}${CRLF}`;
}

/** e.g. `retirement-planner-accumulation-summary-2026-07-29.csv` */
export function csvFilename(table: ExportTable): string {
  const date = table.meta.generatedAt.toISOString().slice(0, 10);
  return `retirement-planner-${table.id}-${date}.csv`;
}
