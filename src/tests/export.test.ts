/**
 * Export Feature Tests
 *
 * Covers scenario save/load round-tripping and validation, CSV serialization,
 * and the nominal -> real conversion used by the exports.
 *
 * Run with: npx tsx src/tests/export.test.ts
 */

import { Account, Assumptions, IncomeStream, Profile } from '../types';
import { getCountryConfig } from '../countries';
import { calculateAccumulation } from '../utils/projections';
import { calculateWithdrawals } from '../utils/withdrawals';
import { inflationFactor, presentValue } from '../utils/export/realDollars';
import { csvFilename, toCsv } from '../utils/export/csv';
import {
  accumulationYearFlows,
  buildAccountsTable,
  buildAccumulationTable,
  buildExportMeta,
  buildWithdrawalTable,
  governmentBenefitsLabel,
  minimumWithdrawalLabel,
  returnScenarioNote,
  taxTreatmentLegend,
} from '../utils/export/tables';
import {
  MAX_SCENARIO_BYTES,
  SCENARIO_SCHEMA_VERSION,
  buildScenario,
  checkScenarioFileSize,
  parseScenario,
  scenarioFilename,
} from '../utils/export/scenario';
import type { ExportTable } from '../utils/export/types';
import { formatCompactCurrency } from '../utils/format';
import { getCountryDefaultPlan } from '../utils/defaultPlan';
import { applyReturnScenario } from '../utils/returnScenarios';
import { withEmployerSubAccounts } from '../utils/employerSubAccounts';
import { writeStorageEntries, type StorageLike } from '../utils/storageWrite';
import { pinCurrentYear } from '../utils/constants';

// Results depend on the calendar year (tax tables are indexed from their own
// year, birth years are estimated from it), so pin it rather than read the
// clock, as calculations.test.ts does.
pinCurrentYear(2026);

// Test utilities
let passedTests = 0;
let failedTests = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    console.log(`  ✓ ${message}`);
    passedTests++;
  } else {
    console.error(`  ✗ ${message}`);
    failedTests++;
  }
}

function assertApprox(actual: number, expected: number, tolerance: number, message: string): void {
  const diff = Math.abs(actual - expected);
  if (diff <= tolerance) {
    console.log(`  ✓ ${message} (got ${actual.toFixed(2)}, expected ${expected.toFixed(2)})`);
    passedTests++;
  } else {
    console.error(`  ✗ ${message} (got ${actual.toFixed(2)}, expected ${expected.toFixed(2)}, diff: ${diff.toFixed(2)})`);
    failedTests++;
  }
}

function assertEqual(actual: unknown, expected: unknown, message: string): void {
  if (actual === expected) {
    console.log(`  ✓ ${message}`);
    passedTests++;
  } else {
    console.error(`  ✗ ${message} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
    failedTests++;
  }
}

function section(name: string): void {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`${name}`);
  console.log('='.repeat(60));
}

// =============================================================================
// Fixtures
// =============================================================================

const usConfig = getCountryConfig('US');

const testAccounts: Account[] = [
  {
    id: 'acc-401k',
    name: 'Company 401(k)',
    type: 'traditional_401k',
    balance: 150000,
    annualContribution: 15000,
    contributionGrowthRate: 0.03,
    returnRate: 0.07,
    employerMatchPercent: 0.5,
    employerMatchLimit: 3000,
    withdrawalRules: { startAge: 60 },
  },
  {
    id: 'acc-roth',
    name: 'Roth IRA',
    type: 'roth_ira',
    balance: 40000,
    annualContribution: 7000,
    contributionGrowthRate: 0,
    returnRate: 0.07,
    withdrawalRules: { startAge: 60 },
  },
];

const testProfile: Profile = {
  country: 'US',
  currentAge: 35,
  retirementAge: 65,
  lifeExpectancy: 90,
  region: 'CA',
  filingStatus: 'married_filing_jointly',
  stateTaxRate: 0.05,
};

const testAssumptions: Assumptions = {
  inflationRate: 0.03,
  safeWithdrawalRate: 0.04,
  retirementReturnRate: 0.05,
};

const testIncomeStreams: IncomeStream[] = [
  {
    id: 'stream-ss',
    name: 'Social Security',
    monthlyAmount: 2500,
    startAge: 67,
    taxTreatment: 'social_security',
  },
];

const FIXED_DATE = new Date('2026-07-29T12:00:00.000Z');

const accumulation = calculateAccumulation(testAccounts, testProfile, usConfig);
const retirement = calculateWithdrawals(
  testAccounts,
  testProfile,
  testAssumptions,
  accumulation,
  usConfig,
  testIncomeStreams
);
const meta = buildExportMeta(testProfile, testAssumptions, 'US', FIXED_DATE);

/** Split a CSV into its data block and its trailing metadata block. */
function splitCsv(csv: string): { header: string; body: string[]; metaLines: string[] } {
  const lines = csv.replace(/^\uFEFF/, '').split('\r\n');
  const blankIndex = lines.indexOf('');
  const dataLines = lines.slice(0, blankIndex);
  return {
    header: dataLines[0],
    body: dataLines.slice(1),
    metaLines: lines.slice(blankIndex + 1).filter(line => line.length > 0),
  };
}

// =============================================================================
// REAL DOLLARS
// =============================================================================

function testRealDollars(): void {
  section('NOMINAL VS REAL CONVERSION');

  assertEqual(inflationFactor(0, 0.03), 1, 'Inflation factor is 1 at year 0');
  assertEqual(inflationFactor(-5, 0.03), 1, 'Inflation factor is 1 for past years');
  assertApprox(inflationFactor(25, 0.03), 2.0938, 0.001, '25 years at 3% compounds to ~2.094x');
  assertApprox(inflationFactor(30, 0), 1, 0.0001, 'Zero inflation never deflates');

  assertApprox(
    presentValue(1_000_000, 25, 0.03),
    477_605.57,
    1,
    '$1M in 25 years is ~$478k today at 3%'
  );
  assertEqual(presentValue(50_000, 0, 0.03), 50_000, 'Present value at year 0 is unchanged');

  // Round trip
  const nominal = 123_456.78;
  assertApprox(
    presentValue(nominal, 12, 0.025) * inflationFactor(12, 0.025),
    nominal,
    0.01,
    'Deflating then reinflating returns the original amount'
  );
}

// =============================================================================
// CSV SERIALIZATION
// =============================================================================

function testCsvEscaping(): void {
  section('CSV ESCAPING');

  const trickyAccounts: Account[] = [
    { ...testAccounts[0], id: 'a1', name: 'Smith, John "Jr"' },
    { ...testAccounts[1], id: 'a2', name: '=HYPERLINK("http://evil","click")' },
  ];
  const trickyAccumulation = calculateAccumulation(trickyAccounts, testProfile, usConfig);
  const table = buildAccumulationTable('balances', trickyAccounts, trickyAccumulation, meta);
  const { header } = splitCsv(toCsv(table));

  assert(
    header.includes('"Smith, John ""Jr"""'),
    'Commas and quotes in account names are escaped'
  );
  assert(
    header.includes(`"'=HYPERLINK`),
    'Formula-leading account names are neutralized with an apostrophe'
  );

  // A leading '-' starts a formula too, unless the text is just a number.
  const dashTable: ExportTable = {
    id: 'test',
    title: 'Test',
    columns: [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'amount', label: 'Amount', type: 'currency' },
    ],
    rows: [
      { name: '-2+3+cmd|calc', amount: -1500.5 },
      { name: '-5', amount: 0 },
      { name: '- spare cash', amount: 1 },
    ],
    meta,
  };
  const dashBody = splitCsv(toCsv(dashTable)).body;
  assertEqual(dashBody[0], "'-2+3+cmd|calc,-1500.5", 'A name starting with "-" is neutralized; a negative number is not');
  assertEqual(dashBody[1], '-5,0', 'Text that is just a negative number is left as a number');
  assertEqual(dashBody[2], "'- spare cash,1", 'A dash-led name gets the apostrophe');
  const deflation = toCsv({ ...dashTable, meta: { ...meta, assumptions: { ...testAssumptions, inflationRate: -0.02 } } });
  assert(deflation.includes('# Inflation rate,-2.00%'), 'A negative percentage in the metadata is left alone');

  // Newlines
  const newlineTable: ExportTable = {
    id: 'test',
    title: 'Test',
    columns: [{ key: 'note', label: 'Note', type: 'text' }],
    rows: [{ note: 'line one\nline two' }],
    meta,
  };
  const { body } = splitCsv(toCsv(newlineTable));
  assert(
    body[0].startsWith('"line one'),
    'Embedded newlines are quoted rather than breaking the row'
  );
}

function testCsvStructure(): void {
  section('CSV STRUCTURE');

  const table = buildAccumulationTable('summary', testAccounts, accumulation, meta);
  const csv = toCsv(table);

  assert(csv.startsWith('\uFEFF'), 'CSV starts with a UTF-8 BOM for Excel');
  assert(csv.includes('\r\n'), 'CSV uses CRLF line endings (RFC 4180)');

  const { header, body, metaLines } = splitCsv(csv);
  assertEqual(
    header,
    'Age,Year,Total Balance,Total Balance (Real),Total Contributions,Total Contributions (Real),Investment Growth,Inflation Factor',
    'Header row is the first line, so spreadsheets auto-detect it'
  );
  assertEqual(
    body.length,
    accumulation.yearlyBalances.length,
    'One data row per projected year'
  );
  assert(
    metaLines.every(line => line.startsWith('#')),
    'Metadata lines come after a blank line and are all comment-prefixed'
  );
  assert(
    metaLines.some(line => line.includes('Inflation rate') && line.includes('3.00%')),
    'Metadata records the inflation rate used'
  );
  assert(
    metaLines.some(line => line.includes('indexed to the inflation rate')),
    'Metadata notes that tax brackets are indexed to inflation'
  );

  assertEqual(
    csvFilename(table),
    'retirement-planner-accumulation-summary-2026-07-29.csv',
    'Filename includes the table id and generation date'
  );
}

function testCsvIgnoredSpendingSteps(): void {
  section('CSV: SPENDING CHANGES THE ENGINE IGNORES ARE NOT LISTED');

  const stepped: Assumptions = {
    ...testAssumptions,
    spendingMode: 'amount',
    annualSpending: 80000,
    spendingSteps: [
      { fromAge: 80, annualSpending: 60000 },
      { fromAge: 65, annualSpending: 0 },
    ],
  };
  const table = buildAccumulationTable(
    'summary', testAccounts, accumulation, buildExportMeta(testProfile, stepped, 'US', FIXED_DATE)
  );
  const { metaLines } = splitCsv(toCsv(table));
  assert(metaLines.some(line => line.startsWith('# Spending from age 80')), 'A change after retirement is listed');
  assert(
    !metaLines.some(line => line.startsWith('# Spending from age 65')),
    'A change at the retirement age, which the engine ignores, is not listed'
  );
}

function testCsvNumbersAreRaw(): void {
  section('CSV NUMERIC OUTPUT');

  const table = buildAccumulationTable('summary', testAccounts, accumulation, meta);
  const { body } = splitCsv(toCsv(table));
  const firstRow = body[0].split(',');

  assert(!body[0].includes('$'), 'Money values carry no currency symbol');
  assert(
    !body[0].includes('"'),
    'Numeric rows need no quoting — no formatted values sneak in'
  );
  assert(
    firstRow.every(field => field === '' || Number.isFinite(Number(field))),
    'Every field in a data row parses as a number (spreadsheets treat them as numeric)'
  );
  assertEqual(firstRow[0], '35', 'First row is the current age');
  assertApprox(
    Number(firstRow[2]),
    190000,
    1,
    'Year 0 total balance matches the starting balances'
  );
  const lastRow = body[body.length - 1].split(',');
  assertEqual(lastRow[6], '', 'The retirement-age row has no growth year, so it is blank rather than a bogus zero');
}

/** Parse a simple (unquoted) CSV data block into rows keyed by header label. */
function csvRecords(csv: string): Record<string, string>[] {
  const { header, body } = splitCsv(csv);
  const labels = header.split(',');
  return body.map(line => {
    const fields = line.split(',');
    return Object.fromEntries(labels.map((label, index) => [label, fields[index]]));
  });
}

function testCsvKeepsRatePrecision(): void {
  section('CSV PRECISION BY COLUMN TYPE');

  const summary = toCsv(buildAccumulationTable('summary', testAccounts, accumulation, meta));
  const records = csvRecords(summary);
  const last = records[records.length - 1];
  assert(
    last['Inflation Factor'].split('.')[1]?.length > 2,
    `Inflation Factor keeps more than 2 decimals (${last['Inflation Factor']})`
  );
  let worst = 0;
  records.forEach(record => {
    const derived = Number(record['Total Balance']) / Number(record['Inflation Factor']);
    worst = Math.max(worst, Math.abs(derived - Number(record['Total Balance (Real)'])));
  });
  assert(
    worst < 0.01,
    `Exported nominal ÷ exported factor reproduces the exported Real column (worst ${worst.toFixed(4)})`
  );
  assert(
    records.every(record => (record['Total Balance'].split('.')[1]?.length ?? 0) <= 2),
    'Currency columns round to cents'
  );

  const taxes = csvRecords(
    toCsv(buildWithdrawalTable('taxes', testAccounts, retirement, testIncomeStreams, meta))
  );
  const taxedRow = taxes.find(record => Number(record['Effective Rate']) > 0)!;
  assertApprox(
    Number(taxedRow['Effective Rate']),
    Number(taxedRow['Total Tax']) / Number(taxedRow['Gross Income']),
    0.000001,
    'Effective Rate keeps its precision (not rounded to whole percent)'
  );

  const tiny: ExportTable = {
    id: 'test',
    title: 'Test',
    columns: [
      { key: 'a', label: 'A', type: 'factor' },
      { key: 'b', label: 'B', type: 'number' },
      { key: 'c', label: 'C', type: 'currency' },
    ],
    rows: [{ a: 1e-12, b: 1e22, c: -0.001 }],
    meta,
  };
  assertEqual(
    splitCsv(toCsv(tiny)).body[0],
    '0,10000000000000000000000,0',
    'Numbers never use scientific notation and never print -0'
  );
}

function testRealColumnsMatchNominal(): void {
  section('REAL COLUMNS');

  const table = buildAccumulationTable('summary', testAccounts, accumulation, meta);

  const lastRow = table.rows[table.rows.length - 1];
  const years = (lastRow.age as number) - testProfile.currentAge;
  const expectedFactor = inflationFactor(years, testAssumptions.inflationRate);

  assertApprox(
    lastRow.inflationFactor as number,
    expectedFactor,
    0.0001,
    'Inflation Factor column equals (1 + i)^(age - current age)'
  );
  assertApprox(
    (lastRow.totalBalance as number) / (lastRow.inflationFactor as number),
    lastRow.totalBalanceReal as number,
    0.01,
    'Nominal divided by the inflation factor equals the Real column'
  );
  assert(
    (lastRow.totalBalanceReal as number) < (lastRow.totalBalance as number),
    'Real balance is smaller than nominal in a positive-inflation world'
  );

  const firstRow = table.rows[0];
  assertEqual(firstRow.inflationFactor, 1, 'Current year has an inflation factor of 1');
  assertEqual(
    firstRow.totalBalance,
    firstRow.totalBalanceReal,
    'Nominal and real agree in the base year'
  );
}

function testTableCoverage(): void {
  section('TABLE BUILDERS');

  const accumulationIds = ['summary', 'balances', 'contributions'] as const;
  accumulationIds.forEach(id => {
    const table = buildAccumulationTable(id, testAccounts, accumulation, meta);
    assert(table.rows.length > 0, `Accumulation "${id}" table has rows`);
    assert(table.columns.length > 0, `Accumulation "${id}" table has columns`);
    const csv = toCsv(table);
    const { header, body } = splitCsv(csv);
    assertEqual(
      header.split(',').length >= table.columns.length,
      true,
      `Accumulation "${id}" header covers every column`
    );
    assertEqual(
      body.length,
      table.rows.length + (table.footer ? 1 : 0),
      `Accumulation "${id}" writes every row (plus footer when present)`
    );
  });

  const withdrawalIds = ['income', 'withdrawals', 'balances', 'taxes', 'incomeStreams'] as const;
  withdrawalIds.forEach(id => {
    const table = buildWithdrawalTable(id, testAccounts, retirement, testIncomeStreams, meta);
    assert(table.rows.length > 0, `Retirement "${id}" table has rows`);
    const { body } = splitCsv(toCsv(table));
    assertEqual(
      body.length,
      table.rows.length + (table.footer ? 1 : 0),
      `Retirement "${id}" writes every row (plus footer when present)`
    );
  });
}

function testFooterTotals(): void {
  section('FOOTER TOTALS');

  const taxTable = buildWithdrawalTable('taxes', testAccounts, retirement, testIncomeStreams, meta);
  assert(!!taxTable.footer, 'Tax table has a lifetime totals footer');

  const summedTax = taxTable.rows.reduce((sum, row) => sum + (row.totalTax as number), 0);
  assertApprox(
    taxTable.footer!.totalTax as number,
    summedTax,
    1,
    'Footer total tax equals the sum of the yearly rows'
  );
  assertApprox(
    taxTable.footer!.totalTax as number,
    retirement.lifetimeTaxesPaid,
    1,
    'Footer total tax matches the engine lifetime figure'
  );

  const contributionsTable = buildAccumulationTable(
    'contributions',
    testAccounts,
    accumulation,
    meta
  );
  const summedContributions = contributionsTable.rows.reduce(
    (sum, row) => sum + (row.total as number),
    0
  );
  assertApprox(
    contributionsTable.footer!.total as number,
    summedContributions,
    1,
    'Contributions footer equals the sum of the yearly totals'
  );

  // With no investment return, the balance grows only by what is contributed,
  // so the lifetime total must equal the growth in balance — not one year more.
  const flatAccounts = testAccounts.map(account => ({ ...account, returnRate: 0 }));
  const flatAccumulation = calculateAccumulation(flatAccounts, testProfile, usConfig);
  const flatTable = buildAccumulationTable('contributions', flatAccounts, flatAccumulation, meta);
  const startingBalance = flatAccounts.reduce((sum, account) => sum + account.balance, 0);
  assertApprox(
    flatTable.footer!.total as number,
    flatAccumulation.totalAtRetirement - startingBalance,
    1,
    'Lifetime contributions (with match) equal the balance they added'
  );
}

function testInvestmentGrowth(): void {
  section('ACCUMULATION INVESTMENT GROWTH');

  const simple: Account[] = [
    {
      id: 'acc-simple',
      name: 'Brokerage',
      type: 'taxable',
      balance: 100000,
      annualContribution: 10000,
      contributionGrowthRate: 0,
      returnRate: 0.07,
    },
  ];
  const simpleAccumulation = calculateAccumulation(simple, testProfile, usConfig);
  const table = buildAccumulationTable('summary', simple, simpleAccumulation, meta);
  assertApprox(table.rows[0].growth as number, 7000, 0.01, 'Year one grows $7,000 (7% of $100k)');
  assertApprox(
    table.rows[1].growth as number,
    8190,
    0.01,
    'Year two grows $8,190 (7% of $117k), not counting the $10k contribution'
  );
  assertEqual(table.rows[0].totalContributions, 10000, 'Contributions are the row’s own year');

  // On every row: balance + contributions + growth = next row's balance.
  const flows = accumulationYearFlows(testAccounts, accumulation);
  const balances = accumulation.yearlyBalances;
  let worst = 0;
  flows.forEach((flow, index) => {
    if (flow.growth === null) return;
    worst = Math.max(
      worst,
      Math.abs(balances[index].totalBalance + flow.contributions + flow.growth - balances[index + 1].totalBalance)
    );
  });
  assert(worst < 0.001, 'Balance + contributions + growth equals the next row’s balance on every row');
  assertEqual(flows[flows.length - 1].growth, null, 'The final retirement-age row has no growth');

  // The CSV carries the same numbers.
  const records = csvRecords(toCsv(table));
  assertEqual(records[1]['Investment Growth'], '8190', 'The CSV shows the same growth');
  assertEqual(records[records.length - 1]['Investment Growth'], '', 'The CSV leaves the last growth blank');
}

function testEmployerMatchColumns(): void {
  section('EMPLOYER MATCH COLUMNS');

  const table = buildAccumulationTable('contributions', testAccounts, accumulation, meta);
  const labels = table.columns.map(column => column.label);

  assert(
    labels.includes('Company 401(k) (Employer)'),
    'Matching accounts get a dedicated employer match column'
  );
  assert(
    !labels.includes('Roth IRA (Employer)'),
    'Non-matching accounts get no match column'
  );

  // Match is capped at the configured limit in every year.
  const largestMatch = Math.max(...table.rows.map(row => row['acc-401k:employer'] as number));
  assertApprox(largestMatch, 3000, 0.01, 'Employer match respects the configured dollar limit');

  // Canadian employer RRSPs match too — this used to be missed by the table.
  const caConfig = getCountryConfig('CA');
  const caProfile: Profile = { ...testProfile, country: 'CA', region: 'ON' };
  const caAccounts: Account[] = [
    {
      id: 'acc-rrsp',
      name: 'Employer RRSP',
      type: 'employer_rrsp',
      balance: 150000,
      annualContribution: 15000,
      contributionGrowthRate: 0.03,
      returnRate: 0.07,
      employerMatchPercent: 0.5,
      employerMatchLimit: 3000,
      withdrawalRules: { startAge: 65 },
    },
  ];
  const caAccumulation = calculateAccumulation(caAccounts, caProfile, caConfig);
  const caMeta = buildExportMeta(caProfile, testAssumptions, 'CA', FIXED_DATE);
  const caTable = buildAccumulationTable('contributions', caAccounts, caAccumulation, caMeta);

  assert(
    caTable.columns.some(column => column.label === 'Employer RRSP (Employer)'),
    'Employer RRSP match is reported, matching the projection engine'
  );
  assertApprox(
    caTable.rows[0]['acc-rrsp:employer'] as number,
    3000,
    0.01,
    'Employer RRSP match is capped at the limit (50% of $15k > $3k)'
  );
}

function testRegionalTaxLabel(): void {
  section('COUNTRY-AWARE LABELS');

  const usTable = buildWithdrawalTable('taxes', testAccounts, retirement, testIncomeStreams, meta);
  assert(
    usTable.columns.some(column => column.label === 'State Tax'),
    'US tax table labels the regional column "State Tax"'
  );

  const caMeta = buildExportMeta(
    { ...testProfile, country: 'CA', region: 'ON' },
    testAssumptions,
    'CA',
    FIXED_DATE
  );
  const caTable = buildWithdrawalTable(
    'taxes',
    testAccounts,
    retirement,
    testIncomeStreams,
    caMeta
  );
  assert(
    caTable.columns.some(column => column.label === 'Provincial Tax'),
    'Canadian tax table labels the regional column "Provincial Tax"'
  );
  assertEqual(caMeta.currency, 'CAD', 'Canadian exports are denominated in CAD');
}

function testCountryWording(): void {
  section('COUNTRY WORDING IN TABLES');

  const usLabels = (id: 'income' | 'withdrawals') =>
    buildWithdrawalTable(id, testAccounts, retirement, testIncomeStreams, meta).columns.map(c => c.label);
  assert(usLabels('withdrawals').includes('RMD'), 'US withdrawals table has an RMD column');
  assert(
    usLabels('income').includes('Income Streams & Benefits'),
    'The income column is "Income Streams & Benefits"'
  );
  assert(!usLabels('income').includes('Retirement Income'), 'The old "Retirement Income" label is gone');

  assertEqual(minimumWithdrawalLabel('CA'), 'RRIF minimum', 'Canada calls the minimum a RRIF minimum');
  assertEqual(governmentBenefitsLabel('CA'), 'CPP/OAS', 'Canada names its benefits CPP/OAS');
  assertEqual(governmentBenefitsLabel('US'), 'Government benefits', 'US benefits are spelled out');

  const legend = (code: 'US' | 'CA', withdrawal: boolean) =>
    taxTreatmentLegend(getCountryConfig(code), withdrawal).map(entry => entry.label);
  assertEqual(
    legend('US', true).join('|'),
    'Pre-tax (RMD required)|Roth (tax-free)|Taxable (capital gains)|HSA',
    'US withdrawal legend'
  );
  assertEqual(
    legend('CA', true).join('|'),
    'Registered (RRIF minimum)|TFSA (tax-free)|Non-registered (capital gains)',
    'Canadian withdrawal legend uses Canadian terms and has no HSA'
  );
  assertEqual(legend('CA', false).join('|'), 'Registered|TFSA|Non-registered', 'Canadian accumulation legend');
  assertEqual(legend('US', false).join('|'), 'Pre-tax|Roth|Taxable|HSA', 'US accumulation legend');
}

/** Sum of the given keys in a row (missing or null cells count as zero). */
function sumKeys(row: Record<string, unknown>, keys: string[]): number {
  return keys.reduce((sum, key) => sum + (typeof row[key] === 'number' ? (row[key] as number) : 0), 0);
}

function testRoth401kEmployerExports(): void {
  section('ROTH 401(K) EMPLOYER SUB-ACCOUNT IN EXPORTS');

  const roth401k: Account = {
    id: 'acc-roth401k',
    name: 'Roth 401(k)',
    type: 'roth_401k',
    balance: 60000,
    annualContribution: 12000,
    contributionGrowthRate: 0.02,
    returnRate: 0.07,
    employerMatchPercent: 0.5,
    employerMatchLimit: 4000,
    withdrawalRules: { startAge: 60 },
  };
  const shown = withEmployerSubAccounts([roth401k, testAccounts[1]]);
  const subId = shown[1].id;
  assertEqual(shown.length, 3, 'The Roth 401(k) gets a generated pre-tax employer balance');
  const acc = calculateAccumulation(shown, testProfile, usConfig);
  const ret = calculateWithdrawals(shown, testProfile, testAssumptions, acc, usConfig, testIncomeStreams);
  const ids = shown.map(account => account.id);

  const balances = buildAccumulationTable('balances', shown, acc, meta);
  assert(
    balances.rows.every(row => Math.abs(sumKeys(row, ids) - (row.total as number)) < 0.01),
    'Accumulation balances: account columns sum to the total on every row'
  );

  const contributions = buildAccumulationTable('contributions', shown, acc, meta);
  const contributionKeys = contributions.columns
    .filter(column => column.type === 'currency' && column.key !== 'total')
    .map(column => column.key);
  assert(
    contributions.rows.every(row => Math.abs(sumKeys(row, contributionKeys) - (row.total as number)) < 0.01),
    'Contributions: own and employer columns sum to the total on every row'
  );
  assert(
    !contributionKeys.includes(`${roth401k.id}:employer`) && contributionKeys.includes(`${subId}:employer`),
    'Employer money is reported once, under the generated balance it is paid into'
  );
  const employerPaid = acc.yearlyBalances.reduce((sum, year) => sum + (year.employerContributions[subId] || 0), 0);
  assert(employerPaid > 0, 'The generated balance receives employer contributions');

  // Without a return, balances grow only by contributions: no double counting.
  const flat = shown.map(account => ({ ...account, returnRate: 0 }));
  const flatAcc = calculateAccumulation(flat, testProfile, usConfig);
  const flatContrib = buildAccumulationTable('contributions', flat, flatAcc, meta);
  assertApprox(
    flatContrib.footer!.total as number,
    flatAcc.totalAtRetirement - flat.reduce((sum, account) => sum + account.balance, 0),
    1,
    'Lifetime contributions equal the balance they added (employer money counted once)'
  );
  const summary = buildAccumulationTable('summary', shown, acc, meta);
  assert(
    summary.rows.every((row, index) => {
      const next = summary.rows[index + 1];
      if (!next) return row.growth === null;
      const sum = (row.totalBalance as number) + (row.totalContributions as number) + (row.growth as number);
      return Math.abs(sum - (next.totalBalance as number)) < 0.01;
    }),
    'Summary: balance + contributions + growth = next balance with the generated account'
  );

  const withdrawals = buildWithdrawalTable('withdrawals', shown, ret, testIncomeStreams, meta);
  assert(
    withdrawals.rows.every(row => Math.abs(sumKeys(row, ids) - (row.total as number)) < 0.01),
    'Withdrawals: account columns sum to the total on every row'
  );
  const remaining = buildWithdrawalTable('balances', shown, ret, testIncomeStreams, meta);
  assert(
    remaining.rows.every(row => Math.abs(sumKeys(row, ids) - (row.total as number)) < 0.01),
    'Remaining balances: account columns sum to the total on every row'
  );
  assert(
    remaining.columns.some(column => column.key === subId),
    'The generated balance has its own column'
  );
}

function testReinvestedMinimumColumns(): void {
  section('REINVESTED MINIMUM WITHDRAWALS IN THE TABLES');

  const config = getCountryConfig('US');
  const profile: Profile = { ...testProfile, currentAge: 75, retirementAge: 75, lifeExpectancy: 80 };
  const accounts: Account[] = [{
    id: 'ira', name: 'IRA', type: 'traditional_ira', balance: 2000000,
    annualContribution: 0, contributionGrowthRate: 0, returnRate: 0,
  }];
  const assumptions = { ...testAssumptions, spendingMode: 'amount' as const, annualSpending: 20000 };
  const exportMeta = buildExportMeta(profile, assumptions, 'US');
  const ret = calculateWithdrawals(
    accounts, profile, assumptions, calculateAccumulation(accounts, profile, config), config, []
  );
  const income = buildWithdrawalTable('income', accounts, ret, [], exportMeta);
  assert(income.columns.some(c => c.key === 'reinvested'), 'Income table has a Reinvested column');
  assertApprox(
    income.footer!.reinvested as number,
    ret.yearlyWithdrawals.reduce((sum, y) => sum + y.reinvestedAmount, 0), 0.01, 'Its footer is the lifetime total'
  );
  const balances = buildWithdrawalTable('balances', accounts, ret, [], exportMeta);
  assert(
    balances.columns.some(c => c.label === 'Reinvested RMDs') &&
      balances.rows.every(row =>
        Math.abs((row.ira as number) + (row[ret.reinvestmentAccount!.id] as number) - (row.total as number)) < 0.01),
    'The opened account has a column, and the columns sum to the total'
  );
}

function testCanadaWithdrawalLabels(): void {
  section('CANADIAN WITHDRAWAL TABLE LABELS');

  const caConfig = getCountryConfig('CA');
  const caPlan = getCountryDefaultPlan('CA');
  const caProfile: Profile = { ...caPlan.profile, currentAge: 60, retirementAge: 65, lifeExpectancy: 90 };
  const caAccounts = caPlan.accounts.map(account => ({ ...account, withdrawalRules: { startAge: 65 } }));
  const caAcc = calculateAccumulation(caAccounts, caProfile, caConfig);
  const caRet = calculateWithdrawals(caAccounts, caProfile, testAssumptions, caAcc, caConfig, []);
  const caMeta = buildExportMeta(caProfile, testAssumptions, 'CA', FIXED_DATE);
  const labels = (id: 'income' | 'withdrawals' | 'taxes' | 'incomeStreams') =>
    buildWithdrawalTable(id, caAccounts, caRet, [], caMeta).columns.map(column => column.label);

  assert(labels('withdrawals').includes('RRIF Minimum'), 'Withdrawals: "RRIF Minimum", not RMD');
  assert(!labels('withdrawals').includes('RMD'), 'Withdrawals: no RMD column');
  assert(labels('income').includes('Income Streams & Benefits'), 'Income: "Income Streams & Benefits"');
  assert(labels('taxes').includes('Provincial Tax'), 'Taxes: "Provincial Tax"');
  assert(!labels('taxes').includes('State Tax'), 'Taxes: no "State Tax"');
  assert(labels('incomeStreams').includes('CPP/OAS'), 'Income streams: CPP and OAS are labelled "CPP/OAS"');
  assert(caRet.yearlyWithdrawals.some(year => year.rmdAmount > 0), 'The plan does take RRIF minimums');
}

function testEveryOptionalFieldRoundTrips(): void {
  section('ROUND TRIP WITH EVERY OPTIONAL FIELD');

  // Required<...> lists every field, so typechecking this file (tests are
  // outside `npm run build`; an editor does it) flags a new optional field
  // here until it is added, and the parser must then carry it through.
  const account: Required<Account> = {
    id: 'acc-full',
    name: 'Everything 401(k)',
    type: 'roth_401k',
    balance: 123456.78,
    annualContribution: 9000,
    contributionGrowthRate: 0.025,
    returnRate: 0.065,
    contributionMode: 'salaryPercent',
    contributionPercent: 0.08,
    employer: {
      flatPercent: 0.03,
      matchTiers: [
        { rate: 1, upToPercent: 0.03 },
        { rate: 0.5, upToPercent: 0.05 },
      ],
      annualMatchCap: 6000,
    },
    employerMatchPercent: 0.5,
    employerMatchLimit: 3000,
    hsaCoverage: 'family',
    salary: 95000,
    salaryGrowthRate: 0.02,
    contributionEndAge: 58,
    spouse: true,
    employerContributionsRoth: true,
    employerFundsFor: 'never-stored',
    withdrawalRules: { startAge: 62 },
    costBasis: 50000,
  };
  const profile: Required<Profile> = {
    country: 'US',
    currentAge: 40,
    retirementAge: 63,
    lifeExpectancy: 95,
    region: 'NY',
    filingStatus: 'single',
    stateTaxRate: 0.0685,
    socialSecurityBenefit: 18000,
    socialSecurityStartAge: 67,
    secondaryBenefitStartAge: 65,
    secondaryBenefitAmount: 8000,
    salary: 120000,
    salaryGrowthRate: 0.03,
    incomeSplitting: true,
  };
  const stream: Required<IncomeStream> = {
    id: 'stream-full',
    name: 'Pension',
    monthlyAmount: 1500,
    startAge: 65,
    endAge: 85,
    taxTreatment: 'fully_taxable',
    inflationAdjusted: false,
  };
  const assumptions: Required<Assumptions> = {
    inflationRate: 0.025,
    safeWithdrawalRate: 0.035,
    retirementReturnRate: 0.05,
    spendingMode: 'amount',
    annualSpending: 70000,
    spendingSteps: [
      { fromAge: 75, annualSpending: 60000 },
      { fromAge: 85, annualSpending: 50000 },
    ],
    conservativeReturnSpread: 0.03,
    optimisticReturnSpread: 0.015,
    marketSwings: 'high',
    riskSpending: 65000,
    appliedReturnScenario: { scenario: 'conservative', adjustment: -0.03 },
  };

  const first = buildScenario(
    { country: 'US', profile, accounts: [account], incomeStreams: [stream], assumptions },
    FIXED_DATE
  );
  const parsed = parseScenario(JSON.stringify(first));
  if (!parsed.ok) {
    assert(false, `The full plan parses (error: ${parsed.error})`);
    return;
  }
  const second = buildScenario(parsed.scenario, FIXED_DATE);
  const reparsed = parseScenario(JSON.stringify(second));
  if (!reparsed.ok) {
    assert(false, `The re-exported plan parses (error: ${reparsed.error})`);
    return;
  }
  const third = buildScenario(reparsed.scenario, FIXED_DATE);
  assertEqual(JSON.stringify(third), JSON.stringify(second), 'Export → import → export is identical');

  // Everything stored survives the first import; only never-stored fields go.
  const { employerFundsFor: _dropAccount, ...storedAccount } = account;
  const { appliedReturnScenario: _dropScenario, ...storedAssumptions } = assumptions;
  void _dropAccount;
  void _dropScenario;
  const expected = { ...first, accounts: [storedAccount], assumptions: storedAssumptions };
  // Key order may differ from the fixture's; the values may not.
  const canonical = (value: unknown): string =>
    JSON.stringify(value, (_key, inner) =>
      inner && typeof inner === 'object' && !Array.isArray(inner)
        ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a.localeCompare(b)))
        : inner
    );
  assertEqual(
    canonical(second),
    canonical(expected),
    'Every stored optional field survives the round trip'
  );
  assertEqual(parsed.scenario.accounts[0].employerFundsFor, undefined, 'The generated-account marker is never imported');
  assertEqual(parsed.scenario.assumptions.appliedReturnScenario, undefined, 'The applied scenario is never imported');
}

// =============================================================================
// SCENARIO SAVE / LOAD
// =============================================================================

function testScenarioRoundTrip(): void {
  section('SCENARIO ROUND TRIP');

  const scenario = buildScenario(
    {
      country: 'US',
      profile: testProfile,
      accounts: testAccounts,
      incomeStreams: testIncomeStreams,
      assumptions: testAssumptions,
    },
    FIXED_DATE
  );

  assertEqual(scenario.app, 'retirement-planner', 'Scenario is stamped with the app id');
  assertEqual(
    scenario.schemaVersion,
    SCENARIO_SCHEMA_VERSION,
    'Scenario carries the current schema version'
  );
  assertEqual(
    scenarioFilename(FIXED_DATE),
    'retirement-plan-2026-07-29.json',
    'Scenario filename is dated'
  );

  const result = parseScenario(JSON.stringify(scenario));
  if (!result.ok) {
    assert(false, `Round trip parses cleanly (error: ${result.error})`);
    return;
  }

  assert(true, 'Round trip parses cleanly');
  assertEqual(
    JSON.stringify(result.scenario.accounts),
    JSON.stringify(testAccounts),
    'Accounts survive the round trip unchanged'
  );
  assertEqual(
    JSON.stringify(result.scenario.assumptions),
    JSON.stringify(testAssumptions),
    'Assumptions survive the round trip unchanged'
  );
  assertEqual(
    JSON.stringify(result.scenario.incomeStreams),
    JSON.stringify(testIncomeStreams),
    'Income streams survive the round trip unchanged'
  );

  // Taxable-account cost basis is an optional field: it round-trips when
  // present and stays undefined when absent (older files).
  const taxableAccount: Account = {
    id: 'acc-taxable',
    name: 'Brokerage',
    type: 'taxable',
    balance: 80000,
    annualContribution: 5000,
    contributionGrowthRate: 0,
    returnRate: 0.06,
    withdrawalRules: { startAge: 65 },
    costBasis: 55000,
  };
  const basisScenario = buildScenario(
    {
      country: 'US',
      profile: testProfile,
      accounts: [taxableAccount],
      incomeStreams: [],
      assumptions: testAssumptions,
    },
    FIXED_DATE
  );
  const basisResult = parseScenario(JSON.stringify(basisScenario));
  if (basisResult.ok) {
    assertEqual(basisResult.scenario.accounts[0].costBasis, 55000, 'Cost basis survives the round trip');
    const noBasis = { ...taxableAccount } as Partial<Account>;
    delete noBasis.costBasis;
    const noBasisResult = parseScenario(
      JSON.stringify({ ...basisScenario, accounts: [noBasis] })
    );
    if (noBasisResult.ok) {
      assertEqual(noBasisResult.scenario.accounts[0].costBasis, undefined, 'Accounts without cost basis still load');
    } else {
      assert(false, `Accounts without cost basis still load (error: ${noBasisResult.error})`);
    }
  } else {
    assert(false, `Cost basis scenario parses (error: ${basisResult.error})`);
  }
  assertEqual(
    result.scenario.profile.currentAge,
    testProfile.currentAge,
    'Profile survives the round trip'
  );

  // Projections from the reloaded scenario must match the original.
  const reloaded = calculateAccumulation(result.scenario.accounts, result.scenario.profile, usConfig);
  assertApprox(
    reloaded.totalAtRetirement,
    accumulation.totalAtRetirement,
    0.01,
    'Reloaded scenario reproduces the same projection'
  );
}

function testScenarioDropsUnknownFields(): void {
  section('SCENARIO SANITIZATION');

  const withJunk = {
    app: 'retirement-planner',
    schemaVersion: 1,
    exportedAt: FIXED_DATE.toISOString(),
    country: 'US',
    profile: { ...testProfile, injected: 'nope' },
    accounts: [{ ...testAccounts[0], injected: 'nope' }],
    incomeStreams: [],
    assumptions: testAssumptions,
    somethingElse: { deeply: 'nested' },
  };

  const result = parseScenario(JSON.stringify(withJunk));
  if (!result.ok) {
    assert(false, `Junk-bearing file still parses (error: ${result.error})`);
    return;
  }

  assert(
    !('injected' in result.scenario.accounts[0]),
    'Unknown account fields are dropped rather than written to storage'
  );
  assert(
    !('injected' in result.scenario.profile),
    'Unknown profile fields are dropped rather than written to storage'
  );
  assert(
    !('somethingElse' in result.scenario),
    'Unknown top-level fields are dropped'
  );
}

function testScenarioSalaryFields(): void {
  section('SCENARIO SALARY AND EMPLOYER FIELDS');

  const profile: Profile = { ...testProfile, salary: 120000, salaryGrowthRate: 0.025 };
  const accounts: Account[] = [
    {
      id: 'acc-401k',
      name: 'Company 401(k)',
      type: 'traditional_401k',
      balance: 150000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0.07,
      contributionMode: 'salaryPercent',
      contributionPercent: 0.06,
      employer: {
        flatPercent: 0.03,
        matchTiers: [{ rate: 1, upToPercent: 0.06 }],
        annualMatchCap: 5000,
      },
    },
    {
      id: 'acc-hsa',
      name: 'HSA',
      type: 'hsa',
      balance: 5000,
      annualContribution: 8000,
      contributionGrowthRate: 0,
      returnRate: 0.05,
      hsaCoverage: 'family',
    },
  ];
  const streams: IncomeStream[] = [
    ...testIncomeStreams,
    {
      id: 'stream-pension',
      name: 'Pension',
      monthlyAmount: 1500,
      startAge: 65,
      taxTreatment: 'fully_taxable',
      inflationAdjusted: false,
    },
  ];
  const scenario = buildScenario(
    { country: 'US', profile, accounts, incomeStreams: streams, assumptions: testAssumptions },
    FIXED_DATE
  );
  const result = parseScenario(JSON.stringify(scenario));
  if (!result.ok) {
    assert(false, `Salary and employer fields parse cleanly (error: ${result.error})`);
    return;
  }
  assertEqual(
    JSON.stringify(result.scenario.accounts),
    JSON.stringify(accounts),
    'Percent-of-pay, employer formula and HSA coverage survive the round trip'
  );
  assertEqual(result.scenario.profile.salary, 120000, 'Salary survives the round trip');
  assertEqual(result.scenario.profile.salaryGrowthRate, 0.025, 'Raise survives the round trip');
  assertEqual(
    result.scenario.incomeStreams[1].inflationAdjusted,
    false,
    'A fixed-payment stream stays fixed'
  );

  const withAccount = (patch: Record<string, unknown>) =>
    JSON.stringify({ ...scenario, accounts: [{ ...accounts[0], ...patch }] });
  const rejects = (text: string, description: string) => {
    const parsed = parseScenario(text);
    assert(!parsed.ok, `${description} is rejected${parsed.ok ? '' : ` — "${parsed.error}"`}`);
  };
  rejects(withAccount({ contributionMode: 'weekly' }), 'An unknown contribution mode');
  rejects(withAccount({ employer: { flatPercent: 0.03, matchTiers: 'all of it' } }), 'Match tiers that are not a list');
  rejects(
    withAccount({ employer: { flatPercent: 0.03, matchTiers: [{ rate: '100%', upToPercent: 0.06 }] } }),
    'A match rate that is not a number'
  );
  rejects(
    JSON.stringify({ ...scenario, incomeStreams: [{ ...streams[1], inflationAdjusted: 'no' }] }),
    'An inflation flag that is not true or false'
  );
}

function testScenarioCoupleFields(): void {
  section('SCENARIO COUPLE FIELDS (v5)');

  const accounts: Account[] = [
    {
      id: 'acc-spouse',
      name: 'Spouse 401(k)',
      type: 'traditional_401k',
      balance: 80000,
      annualContribution: 0,
      contributionGrowthRate: 0,
      returnRate: 0.07,
      contributionMode: 'salaryPercent',
      contributionPercent: 0.06,
      salary: 90000,
      salaryGrowthRate: 0.02,
      contributionEndAge: 60,
      spouse: true,
    },
  ];
  const profile: Profile = { ...testProfile, incomeSplitting: true };
  const scenario = buildScenario(
    { country: 'US', profile, accounts, incomeStreams: testIncomeStreams, assumptions: testAssumptions },
    FIXED_DATE
  );
  assertEqual(scenario.schemaVersion, 7, 'New files are format v7');
  const result = parseScenario(JSON.stringify(scenario));
  if (!result.ok) {
    assert(false, `Couple fields parse cleanly (error: ${result.error})`);
    return;
  }
  assertEqual(
    JSON.stringify(result.scenario.accounts),
    JSON.stringify(accounts),
    'Account salary, raise, end age and spouse flag survive the round trip'
  );
  assertEqual(result.scenario.profile.incomeSplitting, true, 'Income splitting survives the round trip');

  const older = parseScenario(
    JSON.stringify({ ...scenario, schemaVersion: 4, profile: testProfile, accounts: testAccounts })
  );
  assert(older.ok, 'A v4 file still loads');
  if (older.ok) {
    assert(
      older.scenario.accounts.every(a => a.spouse === undefined && a.salary === undefined && a.contributionEndAge === undefined) &&
        older.scenario.profile.incomeSplitting === undefined,
      'and leaves the new fields unset'
    );
  }

  const rejects = (patch: Record<string, unknown>, description: string, inProfile = false) => {
    const parsed = parseScenario(
      JSON.stringify(
        inProfile
          ? { ...scenario, profile: { ...profile, ...patch } }
          : { ...scenario, accounts: [{ ...accounts[0], ...patch }] }
      )
    );
    assert(!parsed.ok, `${description} is rejected${parsed.ok ? '' : ` — "${parsed.error}"`}`);
  };
  const table = buildAccountsTable(accounts, meta, calculateAccumulation(accounts, testProfile, usConfig));
  const keys = table.columns.map(column => column.key);
  assert(
    keys.includes('ownSalary') && keys.includes('contributionEndAge'),
    'The accounts table shows own salary and end age when an account sets them'
  );
  assert(String(table.rows[0].type).includes('spouse'), 'and marks a spouse’s account');
  assertEqual(table.rows[0].contributionPercent, 0.06, 'Percent of pay shows with only an account salary');
  const plainKeys = buildAccountsTable(testAccounts, meta).columns.map(column => column.key);
  assert(
    !plainKeys.includes('ownSalary') && !plainKeys.includes('contributionEndAge'),
    'A plan without them keeps the usual columns'
  );

  rejects({ spouse: 'yes' }, 'A spouse flag that is not true or false');
  rejects({ salary: '90k' }, 'An account salary that is not a number');
  rejects({ contributionEndAge: 'sixty' }, 'An end age that is not a number');
  rejects({ incomeSplitting: 'couple' }, 'An income-splitting flag that is not true or false', true);
}

function testScenarioSpendingFields(): void {
  section('SCENARIO SPENDING FIELDS');

  const assumptions: Assumptions = {
    ...testAssumptions,
    spendingMode: 'amount',
    annualSpending: 85000,
    spendingSteps: [{ fromAge: 75, annualSpending: 65000 }],
  };
  const scenario = buildScenario(
    { country: 'US', profile: testProfile, accounts: testAccounts, incomeStreams: testIncomeStreams, assumptions },
    FIXED_DATE
  );
  const result = parseScenario(JSON.stringify(scenario));
  if (!result.ok) {
    assert(false, `Spending fields parse cleanly (error: ${result.error})`);
    return;
  }
  assertEqual(
    JSON.stringify(result.scenario.assumptions),
    JSON.stringify(assumptions),
    'Spending mode, amount and steps survive the round trip'
  );
  const bad = (patch: Record<string, unknown>, description: string) => {
    const parsed = parseScenario(JSON.stringify({ ...scenario, assumptions: { ...assumptions, ...patch } }));
    assert(!parsed.ok, `${description} is rejected${parsed.ok ? '' : ` — "${parsed.error}"`}`);
  };
  bad({ spendingMode: 'vibes' }, 'An unknown spending mode');
  bad({ spendingSteps: { fromAge: 75 } }, 'Spending steps that are not a list');
  bad({ spendingSteps: [{ fromAge: 'seventy', annualSpending: 1 }] }, 'A step age that is not a number');
}

function testReturnScenarioExports(): void {
  section('RETURN SCENARIO IN EXPORTS');

  const view = applyReturnScenario(testAccounts, testAssumptions, 'conservative');
  const scenarioMeta = buildExportMeta(testProfile, view.assumptions, 'US', FIXED_DATE);
  const scenarioAccumulation = calculateAccumulation(view.accounts, testProfile, usConfig);
  const csv = toCsv(buildAccumulationTable('summary', view.accounts, scenarioAccumulation, scenarioMeta));
  assert(csv.includes('# Return scenario'), 'CSV notes the return scenario it shows');
  assert(csv.includes('3.00%'), 'CSV retirement return is the adjusted rate');
  const plainCsv = toCsv(buildAccumulationTable('summary', testAccounts, accumulation, meta));
  assert(!plainCsv.includes('# Return scenario'), 'Expected returns add no scenario line');

  const saved = buildScenario(
    {
      country: 'US',
      profile: testProfile,
      accounts: testAccounts,
      incomeStreams: testIncomeStreams,
      assumptions: { ...testAssumptions, conservativeReturnSpread: 0.03, optimisticReturnSpread: 0.015 },
    },
    FIXED_DATE
  );
  const parsed = parseScenario(JSON.stringify(saved));
  assert(
    parsed.ok &&
      parsed.scenario.assumptions.conservativeReturnSpread === 0.03 &&
      parsed.scenario.assumptions.optimisticReturnSpread === 0.015,
    'Scenario spreads survive the round trip'
  );
  const rothPlan = buildScenario(
    {
      country: 'US',
      profile: testProfile,
      accounts: [{ ...testAccounts[0], type: 'roth_401k', employerContributionsRoth: true }],
      incomeStreams: testIncomeStreams,
      assumptions: testAssumptions,
    },
    FIXED_DATE
  );
  const rothParsed = parseScenario(JSON.stringify(rothPlan));
  assert(
    rothParsed.ok && rothParsed.scenario.accounts[0].employerContributionsRoth === true,
    'The Roth employer contributions choice survives the round trip'
  );
}

function testPrintReportInputs(): void {
  section('PRINT REPORT INPUTS');

  const view = applyReturnScenario(testAccounts, testAssumptions, 'conservative');
  assertEqual(
    returnScenarioNote(view.assumptions),
    'Conservative: every return 2 points lower than entered (already included in the rates shown)',
    'The scenario note says the shift is already in the rates shown'
  );
  assertEqual(returnScenarioNote(testAssumptions), null, 'Returns as entered need no note');

  const roth401k: Account = {
    id: 'acc-roth401k',
    name: 'Roth 401(k)',
    type: 'roth_401k',
    balance: 50000,
    annualContribution: 10000,
    contributionGrowthRate: 0,
    returnRate: 0.07,
    employerMatchPercent: 0.5,
    employerMatchLimit: 3000,
  };
  const shown = withEmployerSubAccounts([roth401k]);
  const shownAccumulation = calculateAccumulation(shown, testProfile, usConfig);
  const accountsTable = buildAccountsTable(shown, meta, shownAccumulation);
  assertEqual(accountsTable.rows.length, 2, 'The generated employer balance is listed');
  assertEqual(accountsTable.rows[0].type, 'Roth 401(k)', 'The entered account keeps its type');
  assertEqual(
    accountsTable.rows[1].type,
    'Generated: Roth 401(k)’s employer money, pre-tax',
    'The generated balance is marked as generated, naming its account'
  );

  const ca = getCountryDefaultPlan('CA');
  assert(
    !('filingStatus' in ca.profile) && !('stateTaxRate' in ca.profile),
    'A Canadian default plan carries no US filing status or state tax rate'
  );
  const us = getCountryDefaultPlan('US');
  assertEqual(us.profile.filingStatus, 'married_filing_jointly', 'The US default keeps its filing status');
  assertEqual(us.profile.stateTaxRate, 0.05, 'The US default keeps its state tax rate');
}

function testScenarioValidation(): void {
  section('SCENARIO VALIDATION');

  const base = {
    app: 'retirement-planner',
    schemaVersion: 1,
    exportedAt: FIXED_DATE.toISOString(),
    country: 'US',
    profile: testProfile,
    accounts: testAccounts,
    incomeStreams: testIncomeStreams,
    assumptions: testAssumptions,
  };

  const expectFailure = (payload: unknown, description: string, expectedFragment?: string) => {
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const result = parseScenario(text);
    if (result.ok) {
      assert(false, `${description} is rejected`);
      return;
    }
    if (expectedFragment && !result.error.toLowerCase().includes(expectedFragment.toLowerCase())) {
      assert(false, `${description} is rejected with a useful message (got: "${result.error}")`);
      return;
    }
    assert(true, `${description} is rejected — "${result.error}"`);
  };

  expectFailure('not json at all', 'Malformed JSON', 'valid JSON');
  expectFailure('[1,2,3]', 'A JSON array');
  expectFailure({ ...base, app: 'some-other-app' }, 'A file from another app', 'Retirement Planner');
  expectFailure(
    { ...base, schemaVersion: SCENARIO_SCHEMA_VERSION + 1 },
    'A file from a newer version',
    'newer version'
  );
  expectFailure({ ...base, schemaVersion: 0 }, 'An unrecognized schema version');
  expectFailure({ ...base, country: 'UK' }, 'An unsupported country', 'country');
  expectFailure({ ...base, profile: undefined }, 'A missing profile', 'profile');
  expectFailure({ ...base, assumptions: undefined }, 'Missing assumptions', 'assumptions');
  expectFailure({ ...base, accounts: 'lots' }, 'A non-list accounts field', 'accounts');
  expectFailure(
    { ...base, accounts: [{ ...testAccounts[0], type: 'crypto_wallet' }] },
    'An unrecognized account type',
    'account type'
  );
  expectFailure(
    { ...base, accounts: [{ ...testAccounts[0], balance: 'a lot' }] },
    'A non-numeric balance',
    'balance'
  );
  expectFailure(
    { ...base, accounts: [{ ...testAccounts[0], balance: null }] },
    'A null balance'
  );
  expectFailure(
    { ...base, profile: { ...testProfile, currentAge: 'thirty-five' } },
    'A non-numeric age',
    'currentAge'
  );
  expectFailure(
    { ...base, profile: { ...testProfile, filingStatus: 'its_complicated' } },
    'An invalid filing status',
    'filingStatus'
  );
  expectFailure(
    { ...base, incomeStreams: [{ ...testIncomeStreams[0], taxTreatment: 'lottery' }] },
    'An unrecognized income tax treatment',
    'taxTreatment'
  );
  expectFailure(
    { ...base, assumptions: { ...testAssumptions, inflationRate: Infinity } },
    'A non-finite assumption',
    'inflationRate'
  );

  // An older-but-supported version is accepted.
  const okResult = parseScenario(JSON.stringify({ ...base, schemaVersion: 1 }));
  assert(okResult.ok, 'A file at the current schema version is accepted');

  // Accounts saved before withdrawal rules existed still load.
  const legacyAccount = { ...testAccounts[0] };
  delete (legacyAccount as Partial<Account>).withdrawalRules;
  const legacyResult = parseScenario(JSON.stringify({ ...base, accounts: [legacyAccount] }));
  if (legacyResult.ok) {
    assertEqual(
      legacyResult.scenario.accounts[0].withdrawalRules,
      undefined,
      'Accounts without withdrawal rules load (the app normalizes them on read)'
    );
  } else {
    assert(false, `Legacy accounts load (error: ${legacyResult.error})`);
  }
}

function testScenarioValueValidation(): void {
  section('SCENARIO VALUE VALIDATION');

  const base = {
    app: 'retirement-planner',
    schemaVersion: SCENARIO_SCHEMA_VERSION,
    exportedAt: FIXED_DATE.toISOString(),
    country: 'US',
    profile: testProfile,
    accounts: testAccounts,
    incomeStreams: testIncomeStreams,
    assumptions: testAssumptions,
  };
  const rejects = (payload: unknown, description: string, fragment: string) => {
    const result = parseScenario(JSON.stringify(payload));
    if (result.ok) {
      assert(false, `${description} is rejected`);
    } else if (!result.error.toLowerCase().includes(fragment.toLowerCase())) {
      assert(false, `${description} is rejected with a useful message (got: "${result.error}")`);
    } else {
      assert(true, `${description} is rejected — "${result.error}"`);
    }
  };
  const accepts = (payload: unknown, description: string) => {
    const result = parseScenario(JSON.stringify(payload));
    assert(result.ok, `${description} is accepted${result.ok ? '' : ` (error: ${result.error})`}`);
    return result.ok ? result.scenario : null;
  };
  const profile = (patch: Record<string, unknown>) => ({ ...base, profile: { ...testProfile, ...patch } });
  const account = (patch: Record<string, unknown>) => ({
    ...base,
    accounts: [{ ...testAccounts[0], ...patch }, testAccounts[1]],
  });
  const stream = (patch: Record<string, unknown>) => ({
    ...base,
    incomeStreams: [{ ...testIncomeStreams[0], ...patch }],
  });
  const assume = (patch: Record<string, unknown>) => ({
    ...base,
    assumptions: { ...testAssumptions, ...patch },
  });

  // Ages
  rejects(profile({ lifeExpectancy: 1e7 }), 'A life expectancy of 10 million', 'lifeExpectancy');
  rejects(profile({ currentAge: 35.5 }), 'A fractional current age', 'whole number');
  rejects(profile({ currentAge: 17 }), 'A current age under 18', 'currentAge');
  rejects(profile({ currentAge: 101 }), 'A current age over the form limit of 100', 'currentAge');
  rejects(profile({ retirementAge: 101 }), 'A retirement age over 100', 'retirementAge');
  rejects(profile({ lifeExpectancy: 121 }), 'A life expectancy over 120', 'lifeExpectancy');
  // States the forms can leave a plan in (the page asks for them to be
  // fixed), so a file exported from one must load again.
  accepts(profile({ lifeExpectancy: 60 }), 'A life expectancy before retirement, which the form allows');
  accepts(
    profile({ currentAge: 70, retirementAge: 65, lifeExpectancy: 68 }),
    'A life expectancy before the current age, which the form allows'
  );
  accepts(
    profile({ currentAge: 70, retirementAge: 65, lifeExpectancy: 90 }),
    'A retirement age below the current age (already retired)'
  );
  rejects(account({ withdrawalRules: { startAge: 59.5 } }), 'A fractional withdrawal start age', 'startAge');
  rejects(account({ withdrawalRules: { startAge: 500 } }), 'A withdrawal start age over 120', 'startAge');
  rejects(account({ contributionEndAge: -1 }), 'A negative contribution end age', 'contributionEndAge');
  rejects(stream({ startAge: 121 }), 'A stream start age over 120', 'startAge');
  rejects(stream({ endAge: 70.25 }), 'A fractional stream end age', 'endAge');
  rejects(profile({ socialSecurityStartAge: 1000 }), 'A benefit start age over 120', 'socialSecurityStartAge');

  // Amounts
  rejects(account({ balance: -1 }), 'A negative balance', 'balance');
  rejects(account({ annualContribution: -500 }), 'A negative contribution', 'annualContribution');
  rejects(account({ costBasis: -1 }), 'A negative cost basis', 'costBasis');
  rejects(account({ salary: -50000 }), 'A negative account salary', 'salary');
  rejects(account({ balance: 1e300 }), 'An absurd balance', 'too large');
  rejects(profile({ salary: -1 }), 'A negative salary', 'profile.salary');
  rejects(stream({ monthlyAmount: -2500 }), 'A negative stream amount', 'monthlyAmount');
  rejects(assume({ annualSpending: -1 }), 'Negative spending', 'annualSpending');

  // Rates
  rejects(assume({ inflationRate: -1 }), 'Inflation of -100%', 'inflationRate');
  rejects(assume({ inflationRate: 1.5 }), 'Inflation over 100%', 'inflationRate');
  accepts(assume({ inflationRate: -0.02 }), 'Mild deflation');
  rejects(account({ returnRate: -1 }), 'A -100% return', 'returnRate');
  accepts(account({ returnRate: -0.99 }), 'A -99% return (the scenario floor)');
  rejects(assume({ retirementReturnRate: -2 }), 'A retirement return below -99%', 'retirementReturnRate');
  rejects(assume({ safeWithdrawalRate: 4 }), 'A withdrawal rate of 400% (percent typed as a whole number)', 'safeWithdrawalRate');
  rejects(account({ contributionMode: 'salaryPercent', contributionPercent: 1.5 }), 'A contribution of 150% of pay', 'contributionPercent');
  rejects(
    account({ employer: { flatPercent: 3, matchTiers: [] } }),
    'An employer flat contribution of 300% of pay',
    'flatPercent'
  );
  rejects(
    account({ employer: { flatPercent: 0, matchTiers: [{ rate: 1, upToPercent: -0.1 }] } }),
    'A negative match tier ceiling',
    'upToPercent'
  );
  rejects(profile({ stateTaxRate: 5 }), 'A state tax rate of 500%', 'stateTaxRate');
  rejects(assume({ conservativeReturnSpread: -0.02 }), 'A negative scenario spread', 'conservativeReturnSpread');

  // Spending steps
  accepts(
    assume({ spendingMode: 'amount', spendingSteps: [{ fromAge: 75, annualSpending: 1 }, { fromAge: 75, annualSpending: 2 }] }),
    'Two spending steps at the same age, which the form flags but keeps'
  );
  rejects(
    assume({ spendingSteps: [{ fromAge: 75.5, annualSpending: 1 }] }),
    'A fractional step age',
    'fromAge'
  );
  rejects(assume({ spendingSteps: [{ fromAge: 75, annualSpending: -1 }] }), 'A negative step amount', 'annualSpending');

  // Ids
  rejects(
    { ...base, accounts: [testAccounts[0], { ...testAccounts[1], id: testAccounts[0].id }] },
    'Two accounts with the same id',
    'more than once'
  );
  rejects(
    { ...base, incomeStreams: [testIncomeStreams[0], { ...testIncomeStreams[0] }] },
    'Two income streams with the same id',
    'more than once'
  );
  rejects(account({ id: '~reinvested' }), 'The generated reinvestment account id', 'reserved');
  rejects(account({ id: 'acc-401k~employer' }), 'An id with the generated employer marker', 'reserved');
  ['__proto__', 'constructor', 'prototype', 'total', 'age', 'year'].forEach(reserved => {
    rejects(account({ id: reserved }), `An account id of "${reserved}"`, 'reserved');
  });
  rejects(stream({ id: 'total' }), 'A stream id of "total"', 'reserved');
  rejects(account({ id: '' }), 'An empty id', 'empty');
  accepts(
    { ...base, incomeStreams: [{ ...testIncomeStreams[0], id: testAccounts[0].id }] },
    'A stream id equal to an account id (separate tables)'
  );

  // Country membership
  rejects(account({ type: 'rrsp' }), 'A Canadian account type in a US file', 'not an account type');
  rejects(
    { ...base, country: 'CA', profile: { ...testProfile, region: 'ON' }, accounts: [testAccounts[1]] },
    'A US account type in a Canadian file',
    'not an account type'
  );
  rejects(profile({ region: 'ON' }), 'A province in a US file', 'region');
  rejects(
    { ...base, country: 'CA', profile: { ...testProfile, region: 'TX' }, accounts: [] },
    'A state in a Canadian file',
    'region'
  );

  // Legacy files without a region take the country's default.
  const noRegion = { ...testProfile } as Partial<Profile>;
  delete noRegion.region;
  const usLegacy = accepts({ ...base, schemaVersion: 1, profile: noRegion }, 'A US file with no region');
  assertEqual(usLegacy?.profile.region, getCountryDefaultPlan('US').profile.region, 'It takes the US default region');
  const caLegacy = accepts(
    { ...base, schemaVersion: 1, country: 'CA', profile: noRegion, accounts: [], incomeStreams: [] },
    'A Canadian file with no region'
  );
  assertEqual(caLegacy?.profile.region, 'ON', 'It takes the Canadian default province');
  const emptyRegion = accepts(profile({ region: '' }), 'An empty region');
  assertEqual(emptyRegion?.profile.region, 'CA', 'It takes the default region too');

  // Every schema version's shape still loads.
  for (let version = 1; version <= SCENARIO_SCHEMA_VERSION; version++) {
    accepts({ ...base, schemaVersion: version }, `A valid schema v${version} file`);
  }
  rejects({ ...base, schemaVersion: 2.5 }, 'A fractional schema version', 'version');

  // Size cap
  assertEqual(checkScenarioFileSize(20_000), null, 'A normal-sized file may be read');
  assert(
    checkScenarioFileSize(MAX_SCENARIO_BYTES + 1)?.includes('too large') ?? false,
    'A file over the size cap is refused before reading'
  );
  const huge = JSON.stringify({ ...base, padding: 'x'.repeat(MAX_SCENARIO_BYTES) });
  const hugeResult = parseScenario(huge);
  assert(!hugeResult.ok && hugeResult.error.includes('too large'), 'parseScenario also refuses oversized text');
}

function testScenarioCountrySwitch(): void {
  section('SCENARIO COUNTRY HANDLING');

  const caScenario = {
    app: 'retirement-planner',
    schemaVersion: 1,
    exportedAt: FIXED_DATE.toISOString(),
    country: 'CA',
    // A profile whose stored country disagrees with the file's country.
    profile: { ...testProfile, country: 'US', region: 'ON' },
    accounts: [
      {
        id: 'acc-tfsa',
        name: 'TFSA',
        type: 'tfsa',
        balance: 40000,
        annualContribution: 7000,
        contributionGrowthRate: 0,
        returnRate: 0.07,
      },
    ],
    incomeStreams: [],
    assumptions: testAssumptions,
  };

  const result = parseScenario(JSON.stringify(caScenario));
  if (!result.ok) {
    assert(false, `Canadian scenario parses (error: ${result.error})`);
    return;
  }

  assertEqual(result.scenario.country, 'CA', 'File-level country is preserved');
  assertEqual(
    result.scenario.profile.country,
    'CA',
    'Profile country is forced to match the file, so account types stay valid'
  );
}

// =============================================================================
// DEFAULT PLAN (country switch and reset)
// =============================================================================

function testCountryDefaultPlan(): void {
  section('COUNTRY DEFAULT PLAN');

  // "Reset all data" and country switching share this plan. Reset used to
  // restore the US defaults even in Canada mode (a 401(k) and Social
  // Security in a Canadian plan).
  const ca = getCountryDefaultPlan('CA');
  assertEqual(ca.profile.country, 'CA', 'CA plan profile is Canadian');
  assertEqual(ca.profile.region, 'ON', 'CA plan defaults to Ontario');
  assertEqual(ca.accounts.map(a => a.type).join(','), 'employer_rrsp,tfsa', 'CA plan has Employer RRSP + TFSA');
  assertEqual(ca.incomeStreams.length, 0, 'CA plan has no income streams (CPP/OAS live on the profile)');
  assert((ca.profile.secondaryBenefitAmount ?? 0) > 0, 'CA plan sets an OAS amount');

  const us = getCountryDefaultPlan('US');
  assertEqual(us.profile.country, 'US', 'US plan profile is American');
  assertEqual(us.accounts.map(a => a.type).join(','), 'traditional_401k,roth_ira', 'US plan has 401(k) + Roth IRA');
  assertEqual(
    us.incomeStreams.map(stream => stream.taxTreatment).join(','),
    'social_security',
    'US plan has a Social Security stream'
  );

  // Every call yields fresh account ids, so a reset never reuses old ones
  const again = getCountryDefaultPlan('CA');
  assert(again.accounts.every((a, i) => a.id !== ca.accounts[i].id), 'Each plan gets fresh account ids');
}

// =============================================================================
// RUN
// =============================================================================

function testCompactCurrency(): void {
  section('Compact currency (summary tiles)');

  assertEqual(formatCompactCurrency(950), '$950', 'Below $1,000 shows whole dollars');
  assertEqual(formatCompactCurrency(14451), '$14.5k', 'Thousands keep one decimal');
  assertEqual(formatCompactCurrency(173412), '$173.4k', 'Hundreds of thousands keep one decimal');
  assertEqual(formatCompactCurrency(1435043), '$1.44M', 'Millions keep two decimals');
  assertEqual(formatCompactCurrency(999960), '$1.00M', 'Rounding up to the next unit switches units');
  assertEqual(formatCompactCurrency(999.6), '$1.0k', 'Rounding up past $1,000 switches to thousands');
  assertEqual(formatCompactCurrency(-2500), '-$2.5k', 'Negative values keep their sign');
}

/** An in-memory Storage whose Nth setItem call (1-based) throws, like a full quota. */
function fakeStorage(initial: Record<string, string>, failOnWrite?: number) {
  const data = new Map(Object.entries(initial));
  let writes = 0;
  const storage: StorageLike = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => {
      writes++;
      if (writes === failOnWrite) throw new Error('QuotaExceededError');
      data.set(key, value);
    },
    removeItem: key => {
      data.delete(key);
    },
  };
  return { storage, data };
}

function testStorageWriteRollback(): void {
  section('STORAGE: ALL-OR-NOTHING PLAN WRITES');

  const before = { a: 'old-a', b: 'old-b', c: 'old-c' };
  const entries = { a: 'new-a', b: 'new-b', c: 'new-c', d: 'new-d' };

  const ok = fakeStorage(before);
  assert(writeStorageEntries(ok.storage, entries).ok, 'Writes succeed without a failure');
  assertEqual(JSON.stringify(Object.fromEntries(ok.data)), JSON.stringify(entries), 'Every entry is written');

  for (let n = 1; n <= 4; n++) {
    const failing = fakeStorage(before, n);
    const result = writeStorageEntries(failing.storage, entries);
    assert(!result.ok && result.restored, `Failing on write ${n} reports the failure, restored`);
    assertEqual(JSON.stringify(Object.fromEntries(failing.data)), JSON.stringify(before), `Failing on write ${n} leaves the old plan intact`);
  }

  // A key that didn't exist before is removed again, not left with the new value.
  const fresh = fakeStorage({ a: 'old-a' }, 2);
  writeStorageEntries(fresh.storage, { b: 'new-b', a: 'new-a' });
  assertEqual(JSON.stringify(Object.fromEntries(fresh.data)), JSON.stringify({ a: 'old-a' }), 'A new key is removed on rollback');
}

function runAllTests(): void {
  console.log('\n' + '█'.repeat(60));
  console.log('EXPORT FEATURE TEST SUITE');
  console.log('█'.repeat(60));

  testRealDollars();
  testCsvEscaping();
  testCsvStructure();
  testCsvIgnoredSpendingSteps();
  testCsvNumbersAreRaw();
  testCsvKeepsRatePrecision();
  testRealColumnsMatchNominal();
  testTableCoverage();
  testFooterTotals();
  testInvestmentGrowth();
  testEmployerMatchColumns();
  testRegionalTaxLabel();
  testCountryWording();
  testRoth401kEmployerExports();
  testReinvestedMinimumColumns();
  testCanadaWithdrawalLabels();
  testScenarioRoundTrip();
  testScenarioDropsUnknownFields();
  testScenarioCoupleFields();
  testScenarioValidation();
  testScenarioSalaryFields();
  testScenarioSpendingFields();
  testReturnScenarioExports();
  testPrintReportInputs();
  testEveryOptionalFieldRoundTrips();
  testScenarioValueValidation();
  testScenarioCountrySwitch();
  testCountryDefaultPlan();
  testCompactCurrency();
  testStorageWriteRollback();

  console.log('\n' + '='.repeat(60));
  console.log('TEST SUMMARY');
  console.log('='.repeat(60));
  console.log(`  ✓ Passed: ${passedTests}`);
  console.log(`  ✗ Failed: ${failedTests}`);
  console.log(`  Total: ${passedTests + failedTests}`);
  console.log('='.repeat(60) + '\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runAllTests();
