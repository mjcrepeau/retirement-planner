# Retirement Planner

A comprehensive retirement planning calculator that projects portfolio growth, simulates tax-aware withdrawals, and visualizes your financial future through retirement.

✨Vibe✨ coded with Claude -- check results manually for accuracy.

Hosted at: [https://mjcrepeau.github.io/retirement-planner/](https://mjcrepeau.github.io/retirement-planner/)

![Dashboard showing retirement account totals, income, etc.](screenshots/dashboard.png "Main dashboard")

## Features

### Multi-Country Support
The calculator supports retirement planning for both **United States** and **Canada**:

#### United States
- **Account Types**: Traditional 401(k), Roth 401(k), Traditional IRA, Roth IRA, Taxable Brokerage, HSA
- **Tax System**: Federal income tax brackets, the Net Investment Income Tax, a flat state tax rate, capital gains rates
- **Benefits**: Social Security modeled via Income Streams (see below)
- **RMDs**: Required Minimum Distributions starting at age 73 (born before 1960) or 75 (born 1960 or later), per SECURE 2.0

#### Canada
- **Account Types**: RRSP, TFSA, RRIF, LIRA, LIF, FHSA, Non-registered, Employer RRSP
- **Tax System**: Federal tax brackets, provincial tax rates by region
- **Benefits**: CPP (Canada Pension Plan) and OAS (Old Age Security)
- **RRIF Minimums**: Mandatory withdrawals starting at age 72 (the year after RRSP-to-RRIF conversion at 71); an account entered as a RRIF or LIF takes them every year
- **Couples**: "Taxed as a couple" splits income evenly across two returns (a best case)

Switching countries asks for confirmation, then opens a new plan with that country's default accounts, profile, and income streams and your current economic assumptions. Your other plans are kept.

### Named Plans
- **Several Plans**: Keep as many named plans as you like and switch between them from the plan menu under the title
- **Edits Kept Apart**: Changes are remembered as you type, but a plan's saved version changes only when you choose Save. Until then the plan is marked Edited, and you can save, save as a new plan, or revert. Each plan keeps its own unsaved edits while you work on another
- **What Changed**: While a plan has unsaved changes, the Summary's key figures show the difference from the saved version, in today's dollars
- **Compare**: Up to three plans side by side (two on a phone): only the inputs that differ, the results in today's dollars, the chance each lasts, and a chart of their balances by age. Plans for different countries can't be compared
- **Undo**: Saving over, reverting, deleting, and replacing a plan can each be undone for a few seconds

### Portfolio Management
- **Multiple Account Types**: Support for US and Canadian retirement account types
- **Salary**: Optionally enter your salary and yearly raise; workplace accounts can then take contributions as a share of pay
- **Employer Contributions**: Model how your employer actually pays in for 401(k) (traditional and Roth) and Employer RRSP accounts: a flat share of pay, a match in stacked tiers ("100% of the first 3%, then 50% of the next 2%"), and an optional dollar cap. Without a salary, a simpler match (a share of your contribution up to a dollar limit) is available
- **Contribution Limits (US)**: Each account shows its IRS limit, and contributions over the 401(k), total-additions, IRA, or HSA limit in any year are flagged, with age 50+, 60–63 and HSA 55+ catch-ups and limits indexed to inflation
- **Individual Returns**: Set expected return rates per account for the accumulation phase (in retirement every account earns the single Return in retirement)
- **Cost Basis**: Enter a taxable account's cost basis so withdrawals are taxed only on the gains
- **Contribution Growth**: Model salary increases affecting future contributions
- **Configurable Withdrawal Ages**: Set when withdrawals begin from each account to model early retirement scenarios; ages left at their default keep following your retirement age
- **Couples**: A spouse's workplace account can have its own salary, any account can stop contributions at an age before retirement, and (US) a spouse's accounts are checked against their own contribution limits. The plan still runs on one timeline in your age

### Income Streams
Model multiple sources of retirement income beyond portfolio withdrawals:
- **Flexible Sources**: Social Security, pensions, annuities, part-time work, VA disability, rental income, etc.
- **Tax Treatment Options**: Each stream is assigned one of four tax categories:
  - *Social Security* — 0–85% taxable via the IRS provisional-income formula (US); 85% for US benefits received by a Canadian resident, per the tax treaty
  - *Pension / Annuity* — 100% taxable as ordinary income
  - *Other Income* — 100% taxable as ordinary income
  - *Tax-Free* — excluded from taxable income (e.g., VA disability)
- **Start & End Ages**: Configure when each stream begins and optionally the last age it pays
- **Inflation Adjusted or Fixed**: Amounts are in today's dollars and rise with inflation, or mark a stream as a fixed payment (many private pensions and annuities) to keep it at the same nominal amount

### Retirement Projections
- **Accumulation Phase**: Project portfolio growth from now until retirement with compound interest and contributions
- **Withdrawal Phase**: Simulate retirement spending with a fixed, tax-aware withdrawal order (a plan whose retirement age has passed starts withdrawing today)
- **Retirement Spending**: Spend a percentage of the portfolio (the safe withdrawal rate), or enter the amount you'll spend each year after tax, with changes at ages after retirement that you choose (a paid-off mortgage, downsizing). The percentage is your total spending before tax; with an amount, withdrawals also cover the year's tax, and the Summary shows the portfolio needed beside the one projected, as a surplus or a shortfall
- **What Would Fix This**: For a plan that runs short, the Summary solves for the retirement age, the extra monthly savings, or the spending that would make it last, each on its own. For a plan that lasts, it shows how much earlier you could retire or how much more you could spend, and says so when an age or amount is already at its limit
- **Risk Modeling**: The Risk tab runs the plan through 1,000 simulated market histories and gives the chance the money lasts, for your planned retirement age and the ages around it, with the earliest age that reaches 90%, 85% and 80%. Choose how much markets swing (low, medium or high). The Summary shows the plan's own chance
- **Income Stream Integration**: Income streams and benefits count toward spending and reduce the amount needed from portfolio withdrawals
- **Inflation Adjustment**: All projections account for inflation over time
- **Return Scenarios**: Switch every result between Conservative, Expected and Optimistic returns (2 points lower or higher by default, adjustable under Economic assumptions). Exports and the print report say which scenario they show

### Tax-Aware Withdrawals
Each year, withdrawals follow a fixed order, a common rule of thumb for keeping taxes down (not an optimized plan). Only accounts past their configured withdrawal start age are used until the last step.
1. **Required Minimum Distributions (RMDs)**: Mandatory withdrawals from pre-tax accounts starting at age 73 or 75 depending on birth year, which is estimated from your age (RRIF minimum withdrawals from 72 in Canada, or every year for an account already a RRIF or LIF). Any part beyond the year's spending is reinvested, after tax, in a taxable account
2. **Fill the Low Bracket**: More pre-tax withdrawals until ordinary income reaches the standard deduction (with the 65+ addition) plus the top of the 12% bracket (US) or the top of the first federal bracket (Canada), in 2027 dollars indexed to each year, and never more than the year's spending still needs
3. **Roth / TFSA**: Tax-free withdrawals for remaining needs
4. **Taxable / Non-Registered**: Only the gains are taxed
5. **HSA** (US): Modeled as tax-free and penalty-free (assumes qualified medical expenses)
6. **More Pre-Tax**: Further pre-tax withdrawals, at higher brackets, if more is needed
7. **Early Access Fallback**: If every available account is empty, withdraws from accounts before their configured start age: penalty-free ones first (Roth/TFSA, taxable, HSA, then pre-tax accounts past 59½), and US pre-tax accounts before 59½, with the 10% early-withdrawal penalty, last

### Tax Calculations

#### United States
- 2027 Federal income tax brackets (Single and Married Filing Jointly)
- Long-term capital gains rates with 0%/15%/20% brackets
- Net Investment Income Tax (3.8%) on capital gains above $200,000 / $250,000 of income (thresholds fixed by law)
- A flat state tax rate on income other than Social Security, after the standard deduction
- Standard deduction applied automatically, with the additional amount from 65
- The $6,000 deduction for seniors through 2028, with its income phase-out
- Social Security taxation via the provisional-income phase-in (0–85% taxable; the thresholds are frozen by law, not indexed)
- 10% early-withdrawal penalty on pre-tax withdrawals before 59½

#### Canada
- 2027 Federal tax brackets with Basic Personal Amount
- Age and pension income amounts from 65, federal and provincial
- Provincial tax rates for all provinces and territories, with the Ontario surtax and the Quebec federal abatement
- Capital gains inclusion rate (flat 50%, stacked on ordinary income)
- CPP/OAS benefit integration: start-age adjustments, OAS 10% higher from 75, and the OAS clawback

### Visualizations
- **Accumulation Chart**: Stacked area chart showing portfolio growth by account
- **Drawdown Chart**: Portfolio balance through retirement years
- **Income Chart**: Annual retirement income breakdown (withdrawals, income streams by tax treatment, taxes)
- **Tax Chart**: Tax burden over time
- **Composition Chart**: Donut charts of the portfolio at retirement, by account type and by account, each with a table of figures
- **Timeline**: Today, retirement, benefit start ages, RMD/RRIF start, and the end of the plan on one line, with a marker if the money runs out early

### Screenshots
![Graph showing cash accumulation over working years](screenshots/accumulation.png "Accumulation graph")
![Graph showing account drawdown over retirement years](screenshots/drawdown.png "Drawdown graph")
![Graph showing retirement income year by year](screenshots/income.png "Income graph")
![Graph showing retirement tax burden year by year](screenshots/taxes.png "Tax burden graph")
![Table showing yearly income and spending calculations](screenshots/yearly.png "Yearly income table")


### Calculation Transparency
Full visibility into how every number is calculated:

- **Methodology Tab**: Complete reference documentation including:
  - All formulas used in accumulation and withdrawal phases
  - 2027 federal tax brackets for your filing status (and provincial brackets in Canada)
  - Long-term capital gains rate tables
  - IRS Required Minimum Distribution (RMD) table, or the CRA RRIF minimum table
  - The withdrawal order, step by step
  - Important assumptions and limitations

- **Year-by-Year Data Tables**: Expandable tables showing detailed projections:
  - *Accumulation Phase*: Summary, per-account balances, and contributions (with employer match)
  - *Withdrawal Phase*: Income & spending, income streams breakdown, withdrawals by account, remaining balances, and tax details
  - Lifetime totals and color-coded by tax treatment

- **Today's Dollars**: The Summary, the charts and plan comparisons are in today's dollars, and spending is shown after tax. The year-by-year tables are in the future dollars of each year
- **Key Figures**: The headline portfolio figure and a ruled table of key figures (monthly and annual spending, how long the portfolio lasts, taxes in retirement, penalties). Click any figure to see:
  - The formula used to calculate it
  - Step-by-step calculation breakdown
  - Context and explanations for the values

### Exporting Your Data
Three ways to get data out of the planner, from the **Export** menu in the header:

- **Export this plan / all plans (.json)**: Writes the open plan as it is on screen, or every plan with its saved version and unsaved edits, to a dated file. Nothing leaves your browser.
- **Import a file (.json)**: Adds the file's plans to yours. If you already have a plan of that name, you choose whether to replace it or keep both. Every field is validated with readable errors, and unknown fields are dropped rather than written to storage. Files saved before plans had names take the file's name.
- **Print / Save as PDF**: Renders a full report — cover page, plan inputs, summary, charts, year-by-year tables, and methodology — and hands it to your browser's print dialog, so "Save as PDF" produces the file.

Each year-by-year data panel, once expanded, also has a **Download CSV** button in its header that exports whichever view is currently active. CSVs lead with the header row so spreadsheets auto-detect it, carry raw unformatted numbers (currency to the cent, rates and factors at full precision), and append a metadata block after a trailing blank line.

**A note on nominal vs. real dollars**: every figure the engine produces is in nominal (future) dollars. The Summary and charts convert them to today's dollars; the year-by-year tables don't. Exports keep nominal as the primary columns, add a Real column for headline figures, and include an `Inflation Factor` column so any other column can be deflated in a spreadsheet. Tax brackets, deductions, and benefit thresholds are 2027 figures indexed to the assumed inflation rate, as the law indexes them, so deflated tax figures reflect constant real tax policy rather than bracket creep. The exceptions stay fixed, as in law: the US thresholds for taxing Social Security and for the Net Investment Income Tax, and Ontario's $150,000 and $220,000 thresholds. Manitoba and Prince Edward Island do not index by law but are modeled as indexed, and British Columbia's 2027–2030 pause and Alberta's 2% cap on indexing are not modeled.

### User Experience
- **Design**: Results are typeset directly on the page; inputs and controls float above it on "liquid glass" panels
- **Theme**: Choose System (the default, following your device), Light or Dark
- **Data Persistence**: All data saved to localStorage automatically, in that browser only; export and import to move plans between devices
- **Install and Offline**: Add it to a phone's Home Screen; it opens offline
- **Reset Function**: Delete every plan and start over with the current country's defaults (country and theme are kept)
- **Responsive Design**: Works on desktop and mobile devices

## Tech Stack

- **React 19** with TypeScript
- **Vite** for fast development and builds
- **Tailwind CSS v4** for styling
- **Recharts** for data visualization
- **UUID** for unique account identifiers
- **tsx** to run the test suites

## Getting Started

### Prerequisites
- Node.js 20.19+ or 22.12+ (required by Vite 7; CI uses Node 24)
- npm

### Installation

```bash
# Clone the repository
git clone <repository-url>
cd retirement-planner

# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build

# Run tests
npm test
```

### Docker

```bash
# Build and start in production mode
docker compose up -d --build

# Stop and remove container
docker compose down

# View logs
docker compose logs -f
```

The app will be available at `http://localhost`.

## Project Structure

```
src/
├── components/                   # React components
│   ├── AccountForm.tsx           # Form for adding/editing an account
│   ├── AccountList.tsx           # Investment accounts list with contribution-limit warnings
│   ├── AssumptionsForm.tsx       # Economic assumptions, return scenarios and spending
│   ├── Callout.tsx               # Ruled remark (warning/problem) set on the page
│   ├── ChartAccumulation.tsx     # Portfolio growth chart
│   ├── ChartComposition.tsx      # Donut charts of the portfolio at retirement
│   ├── ChartDrawdown.tsx         # Retirement drawdown chart
│   ├── ChartIncome.tsx           # Retirement income chart
│   ├── ChartTax.tsx              # Tax burden chart
│   ├── chartTheme.ts             # Shared axis, grid, cursor, legend and tooltip styling
│   ├── Collapse.tsx              # Region that eases open and closed
│   ├── CountrySelector.tsx       # Country dropdown
│   ├── CsvDownloadButton.tsx     # Per-table CSV download button
│   ├── DataTableAccumulation.tsx # Year-by-year accumulation tables
│   ├── DataTableWithdrawal.tsx   # Year-by-year withdrawal tables
│   ├── EmployerContributionFields.tsx # Salary-based employer formula editor
│   ├── ExportMenu.tsx            # Save/load plan and print report menu
│   ├── Figure.tsx                # On-page heading + caption for charts and tables
│   ├── IncomeStreamForm.tsx      # Form for adding/editing an income stream
│   ├── IncomeStreamList.tsx      # List of income streams
│   ├── Layout.tsx                # Toolbar, page and footer
│   ├── lens.ts                   # Motion for the sliding tab underline and key-figure lens
│   ├── MethodologyPanel.tsx      # Formulas, tables and limitations reference
│   ├── Modal.tsx                 # Dialog over a dimmed scrim
│   ├── NumberInput.tsx           # Number field with grouped thousands and k/m/b input
│   ├── PlanFixes.tsx             # What would make the plan last, or how much room it has
│   ├── PrintReport.tsx           # Printable full report
│   ├── ProfileForm.tsx           # Personal profile form
│   ├── RetirementTimeline.tsx    # Milestones from today to the end of the plan
│   ├── SegmentedControl.tsx      # Tab strip with a sliding underline
│   ├── SettlingControls.tsx      # Tab strip, live text and results frame for settling choices
│   ├── SidebarSection.tsx        # Inputs-panel accordion section
│   ├── SummaryCards.tsx          # Headline figure + key figures table
│   ├── ThemeMenu.tsx             # System / Light / Dark theme picker
│   └── Tooltip.tsx               # Info icon with a glass bubble
├── contexts/
│   └── CountryContext.tsx        # Country state and the switch-country dialog
├── countries/                    # Country-specific configurations
│   ├── index.ts                  # Country config interface & registry
│   ├── usa/                      # United States
│   │   ├── index.ts              # US account types, taxes, penalties
│   │   ├── constants.ts          # US tax tables, NIIT, RMD table, states
│   │   ├── contributionLimits.ts # IRS contribution limit checks
│   │   ├── taxes.ts              # US tax calculations
│   │   ├── withdrawals.ts        # RMD calculations
│   │   └── benefits.ts           # Social Security from profile fields (the app uses income streams)
│   └── canada/                   # Canada
│       ├── index.ts              # CA account types, taxes
│       ├── constants.ts          # CA tax tables, provincial indexing, RRIF table, CPP/OAS
│       ├── taxes.ts              # CA federal and provincial tax calculations
│       ├── withdrawals.ts        # RRIF minimum calculations
│       └── benefits.ts           # CPP/OAS amounts and the OAS clawback
├── assets/fonts/                 # Inter (variable) + OFL license
├── hooks/
│   ├── settlingState.ts          # Live/settled value for the results tab and return scenario
│   ├── useLocalStorage.ts        # State persisted to localStorage
│   ├── useRetained.ts            # Keeps content while a dialog animates closed
│   ├── useRetirementCalc.ts      # Main calculation orchestrator
│   ├── useTap.ts                 # Activates controls on finger-up (iOS quick taps)
│   ├── useTheme.ts               # System / light / dark theme preference
│   └── useToolbarCollapse.ts     # Folds the toolbar's tab row on scroll
├── types/
│   └── index.ts                  # TypeScript type definitions
├── utils/
│   ├── export/                   # Data export (CSV, JSON, print report)
│   │   ├── index.ts              # Public export surface
│   │   ├── types.ts              # ExportTable column/row/metadata types
│   │   ├── tables.ts             # Results -> presentation-neutral tables
│   │   ├── csv.ts                # CSV serialization (RFC 4180)
│   │   ├── scenario.ts           # Plan save/load + validation
│   │   ├── realDollars.ts        # Nominal -> real dollar conversion
│   │   ├── format.ts             # Shared value/filename formatting
│   │   └── download.ts           # Browser file download helper
│   ├── constants.ts              # Chart colors, defaults, calendar year (re-exports US tax tables)
│   ├── defaultPlan.ts            # Each country's starting plan
│   ├── employerContributions.ts  # Employer formula and simple match
│   ├── employerSubAccounts.ts    # Pre-tax balance for a Roth 401(k)'s employer money
│   ├── format.ts                 # Currency, compact and axis formatting
│   ├── incomeStreams.ts          # Income stream amounts by age and tax treatment
│   ├── parseNumber.ts            # Parses typed numbers ("150k", "1.5m")
│   ├── penaltyCalculator.ts      # Early withdrawal penalty rules
│   ├── planFixes.ts              # Solves for retirement age, extra savings and spending
│   ├── planFixText.ts            # Wording of those answers, leaving out changes with no room
│   ├── planInputs.ts             # The plan as entered -> what the results compute from
│   ├── projections.ts            # Accumulation phase calculations
│   ├── registerServiceWorker.ts  # Registers the offline service worker
│   ├── reinvestment.ts           # Account for minimum withdrawals beyond spending
│   ├── requiredPortfolio.ts      # Portfolio needed for an after-tax spending amount
│   ├── returnScenarios.ts        # Conservative / Expected / Optimistic returns
│   ├── spending.ts               # Spending mode and spending changes by age
│   ├── storageKeys.ts            # Shared localStorage key names
│   ├── taxBrackets.ts            # Indexing of tax tables to each year
│   ├── taxes.ts                  # Legacy US tax wrapper
│   ├── withdrawalDefaults.ts     # Default withdrawal start ages
│   └── withdrawals.ts            # Withdrawal phase simulation
├── tests/
│   ├── calculations.test.ts      # Calculation tests (US & CA)
│   ├── export.test.ts            # CSV, table builder & scenario tests
│   ├── invariants.test.ts        # Randomized whole-engine property checks
│   ├── provinces.test.ts         # Every province's tax vs. a second transcription
│   ├── benefits.test.ts          # CPP/OAS, RRIF factors, RMD ages
│   ├── storage.test.ts           # Saved-plan handling and number parsing
│   └── format.test.ts            # Display helpers (compact currency, axes)
├── App.tsx                       # Main application component
├── index.css                     # Design system: theme tokens, glass, components
└── main.tsx                      # Application entry point
public/
├── manifest.webmanifest          # PWA manifest
├── sw.js                         # Service worker for offline use
└── icon.svg, favicon.ico, *.png  # App icons (generated)
scripts/
└── icons.mjs                     # Generates the app icons (needs Playwright's Chromium)
```

## How It Works

### Accumulation Phase
For each year until retirement:
1. Apply investment returns to existing balance
2. Add your contribution (a dollar amount, or a share of that year's salary) and any employer contribution, unless the account stopped contributions at an earlier age
3. Grow a dollar contribution by its growth rate, and the salary by the yearly raise

### Withdrawal Phase
For each year of retirement:
1. Determine spending: the safe withdrawal rate × the portfolio at retirement (total spending before tax), or your after-tax amount for that age, both grown with inflation
2. Subtract income streams and government benefits from the spending need
3. Take Required Minimum Distributions (from age 73 or 75 by birth year; RRIF minimums from 72)
4. Withdraw the rest of the need from accounts in the tax-aware order
5. Calculate federal and state/provincial taxes and any penalties; with an after-tax amount, repeat the year with the tax added to the need until it settles
6. Reinvest any required minimum beyond the year's need in the first taxable account (one is opened if the plan has none)
7. Apply the Return in retirement to the remaining balances

### Key Assumptions
- Investment returns are applied annually
- Contributions are made at year-end
- RMDs follow the IRS Uniform Lifetime Table
- Income streams and government benefits grow with inflation, except income streams marked as fixed payments
- Investment returns are per account while saving; in retirement every account earns the single retirement return rate
- Tax brackets, deductions, and basic personal amounts are 2027 values, indexed from 2027 to each year at the assumed inflation rate (except where the law fixes them, see above)
- CPP and OAS are modeled as 100% taxable income; US Social Security follows the provisional-income phase-in (0–85% taxable)
- With spending as a % of the portfolio, the amount is pre-tax: taxes are paid out of withdrawals rather than added on top. With an after-tax amount, withdrawals cover the tax too
- RMD/RRIF withdrawals beyond the spending need are reinvested after tax; income streams and benefits larger than spending are treated as spent
- From 65, Canadian registered withdrawals count as pension income, as if paid from a RRIF
- The portfolio runs out in the first year it falls short of spending by more than $1

### Limitations
- The answers to what would make a plan last change one input at a time and keep benefits and income streams as entered, though a different retirement age could change them; extra savings are assumed to go into a taxable account
- Roth and TFSA withdrawals are treated as tax- and penalty-free at any age (the US 59½ and 5-year rules for Roth earnings are not modeled)
- HSA withdrawals are treated as tax-free qualified medical spending at any age
- US filing status is single or married filing jointly only; itemized deductions, IRMAA, the rule of 55 and 72(t) exceptions are not modeled
- US contribution checks leave out IRA income limits, the Roth-only catch-up for high earners, and the end of HSA contributions at Medicare; Canada checks no RRSP or TFSA room
- The tax breaks at 65 use your age for both spouses; Quebec's living-alone amount and Nova Scotia's credit for low-income seniors are not modeled
- Locked-in (LIRA/LIF) access limits are not modeled
- US Social Security is entered at the amount for your claiming age; it is not adjusted for claiming earlier or later
- Birth year is estimated from your age, so the RMD start age can be a year off
- Employer match dollar caps are not indexed
- Nothing is withdrawn before retirement, so RMDs due while you are still working are not taken
- A couple is one household on your timeline: a spouse's own age, staggered retirements and survivor changes are not modeled
- The full list is in the app's Methodology tab

## Configuration

### Default Values
| Setting | Default |
|---------|---------|
| Current Age | 35 |
| Retirement Age | 65 |
| Life Expectancy | 90 |
| Inflation Rate | 3% |
| Safe Withdrawal Rate | 4% |
| Retirement Return Rate | 5% |
| CPP Benefit (Canada) | $18,092/year (CPP maximum at 65, January 2026) |
| CPP Start Age (Canada) | 65 |
| OAS Benefit (Canada) | $9,187/year (OAS maximum at 65, early 2027) |
| OAS Start Age (Canada) | 65 |

### Account Defaults
| Setting | Default |
|---------|---------|
| Expected Return | 7% |
| Contribution Growth | 3% |

## Testing

The project includes comprehensive tests for all calculations and exports:

```bash
npm test
```

`src/tests/calculations.test.ts` covers the engine and `src/tests/export.test.ts` the exports; `invariants.test.ts` runs a few hundred seeded random plans and checks properties every plan must satisfy, `provinces.test.ts` checks each province's tax and 65+ credits against an independent transcription of the published tables, and `benefits.test.ts`, `storage.test.ts` and `format.test.ts` cover benefits and minimum withdrawals, saved-plan handling, and display helpers:
- Federal and state/provincial tax calculations (US & Canada), including NIIT, Social Security taxability, the 65+ deductions and credits, the Ontario surtax, Quebec abatement and provincial indexing
- Capital gains taxation with country-specific rules
- RMD calculations (US) and RRIF minimums (Canada), CPP/OAS start ages, the OAS 75+ increase and clawback
- Accumulation phase projections, salary, employer formulas and US contribution limits
- Withdrawal phase simulations: the withdrawal order, reinvested minimums, start ages and early access, penalties, spending modes, the portfolio needed, what would make a plan last, return scenarios, already-retired and $0 plans
- Edge cases (zero balances, long retirements, etc.)
- CSV escaping, structure and precision (quoting, formula neutralization, metadata block)
- Nominal-to-real dollar conversion
- Export table builders for every data-table view, with country wording
- Plan save/load round-tripping and import validation

Run `npm test` for the full suite and current test count.

## Credits

### Contributors
- **bwillem** ([@bguenther3](mailto:bguenther3@gmail.com)) - Multi-country support (Canada)
- **Josh Smith** ([smithgotsurf@gmail.com](mailto:smithgotsurf@gmail.com)) - Configurable account withdrawal age, Income Streams feature
- **Nate Werner** ([@NateWerner](https://github.com/NateWerner)) - Designs for salary and raise modeling, fixed-payment pensions, and spending that changes by age ([#13](https://github.com/mjcrepeau/retirement-planner/pull/13))

## Disclaimer

This tool provides estimates only and should not be considered financial advice. Tax laws change frequently, and individual circumstances vary. Consult a qualified financial advisor for personalized retirement planning.

## License

MIT
