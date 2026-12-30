# How it works

How the planner turns your inputs into a projection, and what it leaves out. The app's **Methodology** tab has the same material with the tax tables and formulas in full.

## Accumulation Phase
For each year until retirement:
1. Apply investment returns to existing balance
2. Add your contribution (a dollar amount, or a share of that year's salary) and any employer contribution, unless the account stopped contributions at an earlier age
3. Grow a dollar contribution by its growth rate, and the salary by the yearly raise

## Withdrawal Phase
For each year of retirement:
1. Determine spending: the safe withdrawal rate × the portfolio at retirement (total spending before tax), or your after-tax amount for that age, both grown with inflation
2. Subtract income streams and government benefits from the spending need
3. Take Required Minimum Distributions (from age 73 or 75 by birth year; RRIF minimums from 72)
4. Withdraw the rest of the need from accounts in the tax-aware order
5. Calculate federal and state/provincial taxes and any penalties; with an after-tax amount, repeat the year with the tax added to the need until it settles
6. Reinvest any required minimum beyond the year's need in the first taxable account (one is opened if the plan has none)
7. Apply the Return in retirement to the remaining balances

## Tax-Aware Withdrawals
Each year, withdrawals follow a fixed order, a common rule of thumb for keeping taxes down (not an optimized plan). Only accounts past their configured withdrawal start age are used until the last step.
1. **Required Minimum Distributions (RMDs)**: Mandatory withdrawals from pre-tax accounts starting at age 73 or 75 depending on birth year, which is estimated from your age (RRIF minimum withdrawals from 72 in Canada, or every year for an account already a RRIF or LIF). Any part beyond the year's spending is reinvested, after tax, in a taxable account
2. **Fill the Low Bracket**: More pre-tax withdrawals until ordinary income reaches the standard deduction (with the 65+ addition) plus the top of the 12% bracket (US) or the top of the first federal bracket (Canada), in 2027 dollars indexed to each year, and never more than the year's spending still needs
3. **Roth / TFSA**: Tax-free withdrawals for remaining needs
4. **Taxable / Non-Registered**: Only the gains are taxed
5. **HSA** (US): Modeled as tax-free and penalty-free (assumes qualified medical expenses)
6. **More Pre-Tax**: Further pre-tax withdrawals, at higher brackets, if more is needed
7. **Early Access Fallback**: If every available account is empty, withdraws from accounts before their configured start age: penalty-free ones first (Roth/TFSA, taxable, HSA, then pre-tax accounts past 59½), and US pre-tax accounts before 59½, with the 10% early-withdrawal penalty, last

## Tax Calculations

### United States
- 2027 Federal income tax brackets (Single and Married Filing Jointly)
- Long-term capital gains rates with 0%/15%/20% brackets
- Net Investment Income Tax (3.8%) on capital gains above $200,000 / $250,000 of income (thresholds fixed by law)
- A flat state tax rate on income other than Social Security, after the standard deduction
- Standard deduction applied automatically, with the additional amount from 65
- The $6,000 deduction for seniors through 2028, with its income phase-out
- Social Security taxation via the provisional-income phase-in (0–85% taxable; the thresholds are frozen by law, not indexed)
- 10% early-withdrawal penalty on pre-tax withdrawals before 59½

### Canada
- 2027 Federal tax brackets with Basic Personal Amount
- Age and pension income amounts from 65, federal and provincial
- Provincial tax rates for all provinces and territories, with the Ontario surtax and the Quebec federal abatement
- Capital gains inclusion rate (flat 50%, stacked on ordinary income)
- CPP/OAS benefit integration: start-age adjustments, OAS 10% higher from 75, and the OAS clawback

## Key Assumptions
- Investment returns are applied annually
- Contributions are made at year-end
- RMDs follow the IRS Uniform Lifetime Table
- Income streams and government benefits grow with inflation, except income streams marked as fixed payments
- Investment returns are per account while saving; in retirement every account earns the single retirement return rate
- Tax brackets, deductions, and basic personal amounts are 2027 values, indexed from 2027 to each year at the assumed inflation rate (except where the law fixes them, see [the note on nominal and real dollars](features.md#exporting-your-data))
- CPP and OAS are modeled as 100% taxable income; US Social Security follows the provisional-income phase-in (0–85% taxable)
- With spending as a % of the portfolio, the amount is pre-tax: taxes are paid out of withdrawals rather than added on top. With an after-tax amount, withdrawals cover the tax too
- RMD/RRIF withdrawals beyond the spending need are reinvested after tax; income streams and benefits larger than spending are treated as spent
- From 65, Canadian registered withdrawals count as pension income, as if paid from a RRIF
- The portfolio runs out in the first year it falls short of spending by more than $1

## Limitations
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

## Default values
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

### Account defaults
| Setting | Default |
|---------|---------|
| Expected Return | 7% |
| Contribution Growth | 3% |
