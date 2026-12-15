# Households: two people, their own accounts, one retirement

> **Shelved (13 Dec 2026).** This full two-person design was not built. A review found it roughly doubles the engine's concepts, with most of the risk in survivor handling and per-person Canadian tax. The lighter version that shipped instead is described under "Couples" in `CLAUDE.md`: per-account salary, a contribution end age, a spouse flag for limits, and an even-split tax option for Canadian couples. If this design is ever picked up, read "Review notes" at the end first; they correct the plan below.

## Context

A Reddit user running the planner in Docker pointed out that "married filing jointly" changes only the tax brackets: there is one salary, one set of ages, and every account belongs to one implied person. Couples have to merge salaries and convert each employer match to dollars by hand, and the IRS limit warnings add both spouses' accounts against one person's limit.

The fix agreed with Matt: each person gets their own tab (ages, salary, accounts, income streams), and a **Household** tab holds the shared settings and shows the combined retirement. Decisions made:

- Two people at most. A plan with one person looks and computes exactly as it does today.
- Person tabs drive both inputs and results (their working years); Household shows retirement.
- Gap years (one retired, one working): a Household setting **Withdrawals begin** — "when both have retired" (default) or "when the first person retires". The second is applied only in spending-amount mode; in % mode the control becomes a note and the saved choice is kept.
- In modeled gap years the working partner's pay has simple payroll tax taken off.
- Canada is fully included: per-person tax, pension income splitting, per-person CPP/OAS and clawback.
- One PR, branch `feat/household`, built as the ordered commits below.

## Data model (`src/types/index.ts`)

Backward compatible: no migration, unset fields mean "one person".

- `PersonId = 'self' | 'partner'`.
- `Person`: `name`, `currentAge`, `retirementAge`, `lifeExpectancy`, `salary?`, `salaryGrowthRate?`, and the CPP/OAS fields (`socialSecurityBenefit`, `socialSecurityStartAge`, `secondaryBenefitAmount`, `secondaryBenefitStartAge`).
- `Profile.name?: string`, `Profile.partner?: Person`. `Profile` stays person one plus the household settings (country, region, filing status, state tax rate).
- `Account.owner?: 'partner' | 'joint'` (unset = self; `joint` only for `taxable` / `non_registered`).
- `IncomeStream.owner?: 'partner'`.
- `Assumptions.withdrawalsBegin?: 'bothRetired' | 'firstRetired'`.
- `YearlyAccountBalance.salaryByPerson`; `YearlyWithdrawal` gains `salaryByPerson`, `contributions`, `employerContributions`, `payrollTax` (all zero outside modeled gap years) and `taxByPerson` (Canada).
- Scenario schema 4 → 5 in `src/utils/export/scenario.ts` (stale: the shipped couple fields took version 5, so a revival would be 5 → 6) (`parseProfile`, `parseAccount`, `parseIncomeStream`, `parseAssumptions`); older files load unchanged.

## New helper: `src/utils/household.ts`

The engine keeps one timeline, person one's age. Everything person-specific converts through an age offset.

- `getPeople(profile)`, `profileFor(profile, id)` (a `Profile`-shaped view of one person, so country functions that take a profile work per person).
- `ownerOf(account | stream)`, `ownerAge(profile, owner, age)`, `birthYearOf(profile, owner)`.
- `householdTimeline(profile, assumptions)` → `firstRetirementAge`, `lastRetirementAge`, `withdrawalStartAge` (per the setting and spending mode), `endAge` (later life expectancy), all in person one's age.
- `isWorking(profile, id, age)`, `salaryOf(profile, id, yearIndex)` (replaces `salaryForYear` in `projections.ts`).

## Engine changes

1. **Accumulation** (`src/utils/projections.ts`): run to `withdrawalStartAge`. Each account contributes only while its owner is working, using the owner's salary for percent-of-pay and match tiers (`employerContributions.ts` is already salary-parameterised). Joint accounts contribute until the phase ends.
2. **Contribution limits** (`src/countries/usa/contributionLimits.ts`): group by owner and use the owner's age for catch-ups. Removes the known false flag.
3. **Withdrawals** (`src/utils/withdrawals.ts`): loop `withdrawalStartAge` → `endAge`. Use the owner's age and birth year in `calculateRMD`, `getAvailableAccounts`, the early-access fallback, `calculatePenalties` (`penaltyCalculator.ts`) and `getDefaultWithdrawalAge`. Income streams (`incomeStreams.ts`) are tested against the owner's age and stop after the owner's life expectancy.
4. **Gap years** (when `withdrawalStartAge < lastRetirementAge`): each year the working person's salary less their own contributions counts toward the spending need; salary less pre-tax contributions is ordinary income; contributions and employer money are added to their accounts (and to taxable basis) after withdrawals. Surplus pay is ignored, as in working years today.
5. **Payroll tax**: new `CountryConfig.calculatePayrollTax(salary, indexFactor)`. US: Social Security to the wage base plus Medicare. Canada: CPP (both tiers) and EI at federal figures. Confirm 2026 rates and ceilings from IRS/SSA and CRA when implementing.
6. **Tax unit**: new `CountryConfig.taxUnit: 'household' | 'individual'`. US stays one joint calculation. For Canada the engine attributes each year's income to people (registered withdrawals and gains to the account owner, joint split evenly, CPP/OAS and streams to their person), applies `splitPensionIncome` (new `src/countries/canada/incomeSplitting.ts`: move up to half of eligible pension income of a person 65+ toward equal taxable incomes), then calls `calculateYearlyTaxes` and `calculateRetirementBenefits` per person via `profileFor`, tracking prior-year income per person for the OAS clawback. The bracket-fill step in `performTaxOptimizedWithdrawal` fills each person's first bracket from their own registered accounts.
7. `requiredPortfolio.ts`, `returnScenarios.ts`, `employerSubAccounts.ts` (the generated balance inherits `owner`) need only pass-through changes.

Documented simplifications: US filing status does not change after the first death; a deceased person's accounts stay with the survivor on their original age schedule; no Social Security survivor or spousal benefits; Quebec uses federal CPP/EI figures; no additional Medicare tax.

## UI

Read the design-system artifact's `project/README.md` first. Tokens and named type styles only; no new materials.

- **`PersonTabs`** (new, a `SegmentedControl` at the top of the inputs panel): `[name] [name] Household`. Rendered only when a partner exists. View state in `App.tsx`, not saved.
- **Adding and removing**: "Add a person" in Personal profile (both countries). "Remove" on the partner's tab opens a `Modal`; their accounts and streams move to the remaining person.
- **Person tab inputs**: About (name, ages, salary, raise; CPP/OAS in Canada), Investment accounts, Income streams, each filtered to the owner. `ProfileForm` is split into `PersonForm` and `HouseholdForm`.
- **Household tab inputs**: Household (region, filing status, state tax, Withdrawals begin), Joint accounts, Economic assumptions.
- **`AccountForm` / `IncomeStreamForm`**: an Owner field (with a partner only); salary hints, start-age defaults and RMD validation use the owner. `normalizeAccount` in `App.tsx` likewise.
- **Person tab results**: key figures (balance at their retirement, this year's contributions and employer money), `ChartAccumulation`, `DataTableAccumulation`, `ChartComposition` and limit warnings for their accounts. Rows come from a new `src/utils/personView.ts`, which filters the accumulation result and continues it with gap-year rows from the retirement result.
- **Household results**: today's four tabs. Tables show both ages; `RetirementTimeline` gets named milestones per person; `SummaryCards` derivations and captions use the household timeline; `ChartIncome` and `DataTableWithdrawal` gain salary, contributions and payroll tax when gap years exist; account tables gain Owner.

## Exports and docs

- `src/utils/export/tables.ts`: owner column, per-person salary, second age column, gap-year columns; CSV and `PrintReport.tsx` pick these up. Print report lists the people.
- `MethodologyPanel.tsx`: a Households section and the new limitations.
- `CLAUDE.md`: household model, schema 5 (6 if revived), new simplifications; drop the "models one person" notes.
- Offer to update the design-system artifact if a component's look changes.

## Commit order

1. Types, `household.ts`, scenario v5, tests.
2. Accumulation and limits per owner.
3. Withdrawal engine per-owner ages and streams.
4. Gap years and payroll tax.
5. Canada per-person tax, splitting, benefits.
6. Tabs and forms.
7. Results: person view, tables, charts, timeline, summary.
8. Exports, print report, methodology, CLAUDE.md.

## Verification

- Before any change, record headline numbers for the default US and Canada plans; after each engine commit a single-person plan must match them exactly.
- `src/tests/calculations.test.ts`: match from the owner's salary; contributions stop at the owner's retirement; RMD, penalty and stream timing by owner age; limits per owner; both gap settings, including "pay covers spending → no withdrawals"; payroll tax; Canadian couple taxed below the same income on one return; pension splitting cap; per-person clawback.
- `src/tests/export.test.ts`: a v4 file loads; v5 round-trips; bad `owner` rejected.
- `npm test`, `npm run lint`, `npm run build`.
- In the browser preview: single plan unchanged; add a partner, move accounts, switch tabs, both gap settings, both countries; light, dark and mobile widths; save and reload a plan; print report and CSV.

## Review notes (13 Dec 2026)

These correct the plan above.

- **First death.** The year after, the deceased's accounts must move to the survivor (RMD/RRIF timing, penalties, Canadian attribution), in accumulation too. Left on their own schedule, Canada would keep taxing a dead person on their own return, and RMD factors would be read past the tables.
- **Survivor's tax and income (US).** Brackets switch to single the year after the first death, and the survivor keeps the larger of the two `social_security` stream totals.
- **Gap years.** Pay counts in the bracket-fill step. Withdrawals needed = spending + income tax + payroll tax − (pay − own contributions) − other income, floored at zero. A working person's workplace accounts are skipped by the early-access fallback, which reports a shortfall instead.
- **Canada.** Only RRSP-family withdrawals and `fully_taxable` streams of an owner 65 or older can be split (not CPP, OAS, gains or TFSA). Draw from the lower-income person first so results do not depend on list order.
- **Limits.** The HSA family limit is shared between spouses.
- **Warnings needed.** "When both have retired" assumes the working partner's pay covers spending; warn when it does not. RMD/RRIF minimums and income that start before withdrawals begin are not modeled; say so.
- **UX.** Adding a person locks US filing status to joint. Charts use calendar year with two people. Every "at retirement" caption names its date. Person results run to when withdrawals begin. Changing an account's owner resets its withdrawal start age (`normalizeAccount` stores the default). Removing a person offers delete or keep. Spending is labelled as household spending.
- **Simplifications to document.** No spousal Social Security or CPP survivor pension, pensions stop at the owner's death, spending does not drop at the first death, joint Canadian accounts split evenly, no spousal amount credit.
- **Checked and fine.** Ages have no cross-field validation, so an already-retired person works. Older app versions refuse a newer scenario file. Switching country resets the profile, partner included.
