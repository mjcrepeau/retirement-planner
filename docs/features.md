# Features

The full feature reference. For a quick overview, see the [README](../README.md); for the formulas and assumptions behind the numbers, see [How it works](how-it-works.md).

## Multi-Country Support
The calculator supports retirement planning for both **United States** and **Canada**:

### United States
- **Account Types**: Traditional 401(k), Roth 401(k), Traditional IRA, Roth IRA, Taxable Brokerage, HSA
- **Tax System**: Federal income tax brackets, the Net Investment Income Tax, a flat state tax rate, capital gains rates
- **Benefits**: Social Security modeled via Income Streams (see below)
- **RMDs**: Required Minimum Distributions starting at age 73 (born before 1960) or 75 (born 1960 or later), per SECURE 2.0

### Canada
- **Account Types**: RRSP, TFSA, RRIF, LIRA, LIF, FHSA, Non-registered, Employer RRSP
- **Tax System**: Federal tax brackets, provincial tax rates by region
- **Benefits**: CPP (Canada Pension Plan) and OAS (Old Age Security)
- **RRIF Minimums**: Mandatory withdrawals starting at age 72 (the year after RRSP-to-RRIF conversion at 71); an account entered as a RRIF or LIF takes them every year
- **Couples**: "Taxed as a couple" splits income evenly across two returns (a best case)

Switching countries asks for confirmation, then opens a new plan with that country's default accounts, profile, and income streams and your current economic assumptions. Your other plans are kept.

## Named Plans
- **Several Plans**: Keep as many named plans as you like and switch between them from the plan menu under the title
- **Edits Kept Apart**: Changes are remembered as you type, but a plan's saved version changes only when you choose Save. Until then the plan is marked Edited, and you can save, save as a new plan, or revert. Each plan keeps its own unsaved edits while you work on another
- **What Changed**: While a plan has unsaved changes, the Summary's key figures show the difference from the saved version, in today's dollars
- **Compare**: Up to three plans side by side (two on a phone): only the inputs that differ, the results in today's dollars, the chance each lasts, and a chart of their balances by age. Plans for different countries can't be compared
- **Undo**: Saving over, reverting, deleting, and replacing a plan can each be undone for a few seconds

## Portfolio Management
- **Multiple Account Types**: Support for US and Canadian retirement account types
- **Salary**: Optionally enter your salary and yearly raise; workplace accounts can then take contributions as a share of pay
- **Employer Contributions**: Model how your employer actually pays in for 401(k) (traditional and Roth) and Employer RRSP accounts: a flat share of pay, a match in stacked tiers ("100% of the first 3%, then 50% of the next 2%"), and an optional dollar cap. Without a salary, a simpler match (a share of your contribution up to a dollar limit) is available
- **Contribution Limits (US)**: Each account shows its IRS limit, and contributions over the 401(k), total-additions, IRA, or HSA limit in any year are flagged, with age 50+, 60–63 and HSA 55+ catch-ups and limits indexed to inflation
- **Individual Returns**: Set expected return rates per account for the accumulation phase (in retirement every account earns the single Return in retirement)
- **Cost Basis**: Enter a taxable account's cost basis so withdrawals are taxed only on the gains
- **Contribution Growth**: Model salary increases affecting future contributions
- **Configurable Withdrawal Ages**: Set when withdrawals begin from each account to model early retirement scenarios; ages left at their default keep following your retirement age
- **Couples**: A spouse's workplace account can have its own salary, any account can stop contributions at an age before retirement, and (US) a spouse's accounts are checked against their own contribution limits. The plan still runs on one timeline in your age

## Income Streams
Model multiple sources of retirement income beyond portfolio withdrawals:
- **Flexible Sources**: Social Security, pensions, annuities, part-time work, VA disability, rental income, etc.
- **Tax Treatment Options**: Each stream is assigned one of four tax categories:
  - *Social Security* — 0–85% taxable via the IRS provisional-income formula (US); 85% for US benefits received by a Canadian resident, per the tax treaty
  - *Pension / Annuity* — 100% taxable as ordinary income
  - *Other Income* — 100% taxable as ordinary income
  - *Tax-Free* — excluded from taxable income (e.g., VA disability)
- **Start & End Ages**: Configure when each stream begins and optionally the last age it pays
- **Inflation Adjusted or Fixed**: Amounts are in today's dollars and rise with inflation, or mark a stream as a fixed payment (many private pensions and annuities) to keep it at the same nominal amount

## Retirement Projections
- **Accumulation Phase**: Project portfolio growth from now until retirement with compound interest and contributions
- **Withdrawal Phase**: Simulate retirement spending with a fixed, tax-aware withdrawal order (a plan whose retirement age has passed starts withdrawing today)
- **Retirement Spending**: Spend a percentage of the portfolio (the safe withdrawal rate), or enter the amount you'll spend each year after tax, with changes at ages after retirement that you choose (a paid-off mortgage, downsizing). The percentage is your total spending before tax; with an amount, withdrawals also cover the year's tax, and the Summary shows the portfolio needed beside the one projected, as a surplus or a shortfall
- **What Would Fix This**: For a plan that runs short, the Summary solves for the retirement age, the extra monthly savings, or the spending that would make it last, each on its own. For a plan that lasts, it shows how much earlier you could retire or how much more you could spend, and says so when an age or amount is already at its limit
- **Risk Modeling**: The Risk tab runs the plan through 1,000 simulated market histories and gives the chance the money lasts, for your planned retirement age and the ages around it, with the earliest age that reaches 90%, 85% and 80%. Choose how much markets swing (low, medium or high). The Summary shows the plan's own chance
- **Income Stream Integration**: Income streams and benefits count toward spending and reduce the amount needed from portfolio withdrawals
- **Inflation Adjustment**: All projections account for inflation over time
- **Return Scenarios**: Switch every result between Conservative, Expected and Optimistic returns (2 points lower or higher by default, adjustable under Economic assumptions). Exports and the print report say which scenario they show

## Visualizations
- **Accumulation Chart**: Stacked area chart showing portfolio growth by account
- **Drawdown Chart**: Portfolio balance through retirement years
- **Income Chart**: Annual retirement income breakdown (withdrawals, income streams by tax treatment, taxes)
- **Tax Chart**: Tax burden over time
- **Composition Chart**: Donut charts of the portfolio at retirement, by account type and by account, each with a table of figures
- **Timeline**: Today, retirement, benefit start ages, RMD/RRIF start, and the end of the plan on one line, with a marker if the money runs out early

## Calculation Transparency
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

## Exporting Your Data
Three ways to get data out of the planner, from the **Export** menu in the header:

- **Export this plan / all plans (.json)**: Writes the open plan as it is on screen, or every plan with its saved version and unsaved edits, to a dated file. Nothing leaves your browser.
- **Import a file (.json)**: Adds the file's plans to yours. If you already have a plan of that name, you choose whether to replace it or keep both. Every field is validated with readable errors, and unknown fields are dropped rather than written to storage. Files saved before plans had names take the file's name.
- **Print / Save as PDF**: Renders a full report — cover page, plan inputs, summary, charts, year-by-year tables, and methodology — and hands it to your browser's print dialog, so "Save as PDF" produces the file.

Each year-by-year data panel, once expanded, also has a **Download CSV** button in its header that exports whichever view is currently active. CSVs lead with the header row so spreadsheets auto-detect it, carry raw unformatted numbers (currency to the cent, rates and factors at full precision), and append a metadata block after a trailing blank line.

**A note on nominal vs. real dollars**: every figure the engine produces is in nominal (future) dollars. The Summary and charts convert them to today's dollars; the year-by-year tables don't. Exports keep nominal as the primary columns, add a Real column for headline figures, and include an `Inflation Factor` column so any other column can be deflated in a spreadsheet. Tax brackets, deductions, and benefit thresholds are 2027 figures indexed to the assumed inflation rate, as the law indexes them, so deflated tax figures reflect constant real tax policy rather than bracket creep. The exceptions stay fixed, as in law: the US thresholds for taxing Social Security and for the Net Investment Income Tax, and Ontario's $150,000 and $220,000 thresholds. Manitoba and Prince Edward Island do not index by law but are modeled as indexed, and British Columbia's 2027–2030 pause and Alberta's 2% cap on indexing are not modeled.

## User Experience
- **Design**: Results are typeset directly on the page; inputs and controls float above it on "liquid glass" panels
- **Theme**: Choose System (the default, following your device), Light or Dark
- **Data Persistence**: All data saved to localStorage automatically, in that browser only; export and import to move plans between devices
- **Install and Offline**: Add it to a phone's Home Screen; it opens offline
- **Reset Function**: Delete every plan and start over with the current country's defaults (country and theme are kept)
- **Responsive Design**: Works on desktop and mobile devices
