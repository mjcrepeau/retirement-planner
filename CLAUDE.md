# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev      # Start development server
npm run build    # TypeScript check + production build
npm run lint     # ESLint
npm test         # Run calculation + export tests
npm run test:watch  # Re-run calculation tests on change
npm run preview  # Serve the production build
```

## Architecture

This is a React retirement planning calculator that projects portfolio growth and simulates tax-optimized withdrawals.

### Core Calculation Flow

1. **Accumulation Phase** (`src/utils/projections.ts`): Projects account growth from current age to retirement using compound interest, annual contributions, contribution growth rates, and employer matching.

2. **Withdrawal Phase** (`src/utils/withdrawals.ts`): Simulates retirement spending with a tax-optimized withdrawal strategy. Spending comes from `Assumptions.spendingMode` (`src/utils/spending.ts`): `'withdrawalRate'` (default) is portfolio × SWR, pre-tax, grown by inflation; `'amount'` is `annualSpending` in today's dollars, after tax, changed by `spendingSteps`. In the amount mode each year runs as a trial on copied balances (`simulateYear`) and is repeated with the tax added to the need until it settles (secant steps once fixed-point passes slow down), then committed. The phase starts at `effectiveRetirementAge(profile)` (`projections.ts`: the retirement age, or today's age for a plan already retired) and runs whenever there are accounts, even with $0 projected (`calculateRetirementPhase` in `useRetirementCalc`). `portfolioDepletionAge` is the first year short of its spending by more than `SHORTFALL_TOLERANCE` ($1, `constants.ts`); an empty portfolio with spending covered by income has not run out (`accountDepletionAges` tracks empty accounts). `calculateRequiredPortfolio` (`src/utils/requiredPortfolio.ts`) binary-searches a scale on the projected balances (split equally across the accounts when the projection is $0) for the smallest portfolio with no spending shortfall to life expectancy, returning null only when no portfolio up to 100× the lifetime spending would last; `useRetirementCalc` returns it as `requiredPortfolio`. Each year:
   - Takes Required Minimum Distributions (RMDs) from traditional accounts first. The start age comes from `getRMDStartAge(birthYear)`: US 73 if born before 1960, 75 otherwise (SECURE 2.0); Canada RRIF minimums from 72 (RRSP-family accounts and LIRAs convert at 71; no minimum is due in the conversion year, so the first minimum is at 72, using the CRA factor for age on January 1, i.e. age − 1); accounts already typed `rrif` or `lif` owe the minimum every year, at 1/(90 − age on January 1) below 71. Birth year is estimated from current age (`birthYearFromAge`), so it can be off by one
   - Fills the tax bracket with additional traditional withdrawals, country-aware: US fills the standard deduction + 12% bracket, Canada fills to the top of the first (14%) federal bracket
   - Uses Roth accounts (tax-free)
   - Uses taxable accounts (with capital gains tracking)
   - Uses HSA last
   - Falls back to additional traditional withdrawals if needed
   - Final fallback: if all available accounts are exhausted, withdraws from accounts before their configured start age, penalty-free ones first (Roth, taxable, HSA, traditional past the penalty age) and those incurring early-withdrawal penalties (10% for US traditional accounts before age 59.5) last

3. **Tax Calculations** (`src/countries/{usa,canada}/taxes.ts`, exposed as `CountryConfig.calculateYearlyTaxes`; `src/utils/taxes.ts` is only a legacy US wrapper): computes federal + regional tax including capital gains (US: 2027 brackets with 0%/15%/20% capital gains rates, with any standard deduction unused by ordinary income offsetting gains; Canada: 50% capital gains inclusion stacked on ordinary income, federal and provincial basic personal amounts applied as non-refundable credits at the lowest bracket rate rather than deductions, plus the Quebec abatement and Ontario surtax). Brackets, deductions, basic personal amounts and the bracket-fill target are `TAX_DATA_YEAR` (2027) values indexed by the assumed inflation rate from that year to each calendar year (`taxIndexFactor` and `scaleBrackets` in `src/utils/taxBrackets.ts`, passed as the `indexFactor` parameter; below 1 for a year before 2027), matching how both countries index them in law; provinces follow `PROVINCIAL_INDEXATION` / `PROVINCIAL_FIXED_THRESHOLDS` in `src/countries/canada/constants.ts` (PEI and Manitoba not indexed, Ontario's $150k/$220k thresholds fixed). Spending, benefits and income streams use a separate multiplier from today. The calendar year comes from `currentCalendarYear()` (`constants.ts`), which tests fix with `pinCurrentYear`. CPP and OAS are modeled as 100% taxable (OAS is 10% higher from 75, on top of any deferral, before the clawback; CPP/OAS start ages are clamped to 60–70 / 65–70); US Social Security taxability follows the provisional-income phase-in (0–85%, `calculateTaxableSocialSecurity`) with statutorily frozen thresholds that are deliberately NOT inflation-indexed. The bracket-fill planning step still estimates benefit income at the flat 85% maximum (the exact amount depends on withdrawals not yet decided at that point). The OAS clawback compares prior-year taxable income (deflated to today's dollars) against the current-year threshold — all clawback math is done in today's dollars.

### Data Flow

- `App.tsx` holds state for accounts, profile, assumptions, and income streams (persisted to localStorage via `useLocalStorage`). The country lives in `CountryContext`, which also owns the switch-country confirmation dialog; the theme lives in `useTheme` (`theme` key: `'system'` (the default, following `prefers-color-scheme` live), `'light'` or `'dark'`; an old `darkMode` boolean is migrated, kept as a choice only where it differs from the system setting, since the old hook saved the system value on every first visit), picked in `ThemeMenu`
- `useRetirementCalc` hook orchestrates calculations, returning `AccumulationResult` and `RetirementResult`
- Return scenarios (`src/utils/returnScenarios.ts`): `App` keeps a `returnScenario` view state (not saved) and computes results from `shown = applyReturnScenario(accounts, assumptions, scenario)`, which shifts every account return and the retirement return by `conservativeReturnSpread` / `optimisticReturnSpread` (default 2 points) and tags the copy with `appliedReturnScenario` so exports and the print report can say which scenario they show. Results, charts, tables and `PrintReport` take `shown`; the inputs panel and saved plans use the plan as entered
- Chart components receive results and render visualizations using Recharts

### Key Types (`src/types/index.ts`)

- `Account`: Investment account with balance, contributions, return rate, type (traditional_401k, roth_ira, etc.). Workplace accounts (401k, employer RRSP; `acceptsEmployerContributions`) can set `contributionMode: 'salaryPercent'` + `contributionPercent` and a salary-based `employer` formula (`flatPercent`, stacked `matchTiers`, optional `annualMatchCap`); both need a salary (`Profile.salary`, or the account's own `salary`, see Couples) and fall back to `annualContribution` / the older `employerMatchPercent` + `employerMatchLimit` without one. The form converts the older match to an equivalent tier once a salary exists (`convertLegacyMatch`). Without a salary the older match applies even when a formula is also saved, since that is what the form shows then. `hsaCoverage` picks the HSA limit
- `Profile`: User info including ages, filing status, region, and optional `salary` / `salaryGrowthRate` (default `DEFAULT_SALARY_GROWTH`). The `socialSecurity*` fields are Canada's CPP and `secondaryBenefit*` is OAS; US Social Security is an `IncomeStream`
- `IncomeStream`: Social Security, pensions and other income, in today's dollars, with a tax treatment and start/end ages. `inflationAdjusted: false` makes it a fixed nominal payment
- `Account.costBasis`: taxable accounts' basis for capital gains
- `Assumptions`: Economic parameters (inflation, withdrawal rate, retirement return) and the spending mode (`spendingMode`, `annualSpending`, `spendingSteps`)
- `AccumulationResult` / `RetirementResult`: Yearly projections with balances, withdrawals, taxes. Each accumulation row records the year's `contributions`, `employerContributions` and `salary` (zero in the retirement-age row), and each retirement row records `incomeByStream`; tables, charts and exports read these rather than recomputing employer money or splitting stream income

### Key Features

**Configurable Withdrawal Ages:**
- Each account has optional `withdrawalRules: { startAge: number }`, stored only when the user chose an age that differs from the default (`chosenWithdrawalRules`), so defaults keep following the retirement age. `App` fills defaults in memory for the results only (`withWithdrawalAge`); storage and saved plans keep the plan as entered
- Defaults are smart: US accounts with an early-withdrawal penalty default to 60; everything else defaults to retirement age, capped at the RMD/RRIF age for accounts that have one
- Validation enforces RMD age constraints (can't delay past the RMD age: 73 or 75 US, 72 Canada); the engine also makes such accounts available from the RMD age whatever start age is saved
- Early withdrawals trigger 10% penalty for US traditional accounts before age 59.5

**Export (`src/utils/export/`):**

Three export paths share one foundation. `tables.ts` turns results into presentation-neutral `ExportTable` objects (columns + rows + metadata); `csv.ts` serializes them for spreadsheets and `PrintReport.tsx` renders the same objects as HTML. Add a column once and both outputs get it.

- **Scenario JSON** (`scenario.ts`): saves/loads all five localStorage keys plus `schemaVersion` (2 added salary and employer formulas, 3 the spending mode, 4 Roth employer contributions, 5 the couple fields; older files still load). Import validates every field's type and value (whole ages within the form limits, non-negative amounts, rates in range, unique non-reserved ids, account types and region of the file's country; a missing region takes the country default) and caps the file at `MAX_SCENARIO_BYTES` (`checkScenarioFileSize` before reading), drops unknown fields, then writes storage and reloads — the same approach country switching uses, so providers re-initialize cleanly. Bump `SCENARIO_SCHEMA_VERSION` on any breaking shape change.
- **CSV**: one button per data-table view, exporting whatever view is active. Header row first (so spreadsheets auto-detect it), metadata after a trailing blank line, raw unformatted numbers (currency to the cent, rates and factors to 10 decimals, never scientific), UTF-8 BOM, CRLF. Text cells that could start a formula (`= + - @`, tab, CR) get a leading apostrophe unless they are a plain number. Country wording (RMD vs RRIF minimum, CPP/OAS, the tax-treatment legends) comes from helpers in `tables.ts` that the on-screen tables share.
- **Print report** (`PrintReport.tsx`): mounts off-screen at a fixed 720px (7.5in at 96dpi) because Recharts measures its container and cannot size an element with no layout. Charts must be passed `animate={false}` — Recharts reveals series by animating a clip path from zero width, so an animating chart prints blank. The report always uses the light palette: `.dark .print-report` re-declares the light tokens (it shares the `:root` block in `index.css`), so the page keeps its theme while the print dialog is open. Any new theme token belongs in that shared block.

**Nominal vs. real dollars:**

Everything the engine outputs is nominal (future) dollars. `presentValue`/`inflationFactor` in `export/realDollars.ts` are the single conversion point, used by both `SummaryCards` and the exports. Exports carry nominal as the primary columns, a Real column for headline figures, and an `Inflation Factor` column so any other column can be deflated in a spreadsheet. Tax brackets and thresholds are indexed to the assumed inflation rate, so deflated tax figures reflect constant real tax policy (no artificial bracket creep).

**Known Simplifications (Penalty Calculations):**
- Roth contributions vs earnings not tracked separately. In reality, Roth contributions can be withdrawn penalty-free at any time; only earnings face the 10% penalty before age 59.5.
- HSA non-medical penalty (20% before age 65) not implemented. HSA withdrawals are modeled as penalty-free.
- 5-year rule for Roth accounts not tracked. Account opening dates are not stored.
- FHSA accounts are modeled as traditional/pretax (assumed transferred to RRSP and taxed on withdrawal).

**Known Simplifications (Tax Credits & Deductions):**
- US: only the regular standard deduction; the additional 65+ standard deduction and the OBBBA $6,000 senior deduction (2025–2028) are not modeled.
- Canada: only the basic personal amount credit, at its maximum (high-income phase-down ignored); the age amount and pension income amount credits are not modeled.

**Contribution limits (US, `src/countries/usa/contributionLimits.ts`):** 2027 IRS limits indexed to the inflation assumption from 2027 to each row's calendar year, checked per working year by `checkContributionLimits` and shown under Investment accounts. They are warnings only: contributions are projected as entered. Limits are per person: accounts with `spouse: true` are checked apart from the rest, except HSAs on family coverage, which share the one family limit (with a catch-up each). Catch-up ages use the row's whole-year age, which is the plan's (your) age for both people.

**Couples (the light model):**

The plan is one household on one timeline in one person's age; there is no second person in the engine. Three optional `Account` fields and one `Profile` flag cover where a spouse differs. A plan that sets none of them computes exactly as before.
- `Account.salary` / `Account.salaryGrowthRate`: the pay a workplace account's percent-of-pay contribution and employer formula use (`accountSalaryForYear` in `projections.ts`), falling back to the profile's. The form's salary-based employer UI appears when either salary exists. Accumulation rows' `salary` is still the profile's.
- `Account.contributionEndAge`: own and employer contributions stop from this age (`isContributingAt`); ignored at or past retirement age. An age before retirement is a timeline milestone ("Spouse stops contributing" when every account ending then is a spouse's), and the account list shows "Stopped at N" once the plan's age reaches it.
- `Account.spouse`: only groups the contribution-limit checks and tags the account in the list and print report; the engine ignores it otherwise. Asked near the top of the form for couples (US married filing jointly, Canada taxed as a couple) or an account already marked; in Canada it changes only the wording, since no contribution room is checked there, and the form then words the contribution, salary, employer formula and limit hints as the spouse's while saying that ages (end age, withdrawals, penalty, RMDs) are still yours.
- `Profile.incomeSplitting` (Canada, "Taxed as: a couple"): `calculateYearlyTaxes` returns twice the tax on half the income, `getLowBracketFillTarget` doubles, and the OAS clawback tests half the means-test income. An even-split best case, not per-person tax. A spouse's CPP/OAS are entered as income streams and get no clawback.
- Not modeled: a spouse's own age (their RMD/RRIF, penalty and catch-up timing use the plan's age), years where one spouse draws down while the other works, and anything at the first death. `docs/household-plan.md` is the shelved design for a full two-person model, with review notes on what it would have to get right.

**Known Simplifications (Employer Contributions):**
- Employer money goes into the account it is attached to and is taxed like it, except on a Roth 401(k): unless `employerContributionsRoth` is set, `withEmployerSubAccounts` (`src/utils/employerSubAccounts.ts`) adds a generated traditional 401(k) after it (`<id>~employer`, marked `employerFundsFor`) and the projection pays the employer money there. It copies the Roth's start age only when one of 60 or later is set; otherwise it takes the traditional default (60), so early Roth withdrawals don't draw it with the penalty. `App` applies it in `shown`, so results, limits and exports include the generated balance. Today's Roth 401(k) balance is taken as all Roth.
- The 415(c) total-additions check sums all 401(k) accounts, as if they were one employer's plan.

**Known Simplifications (Spending & Income):**
- In the "% of portfolio" mode the spending target is pre-tax; withdrawals are not grossed up to cover taxes. The "amount" mode is after tax.
- The portfolio needed keeps the projected mix of accounts; a different mix would need a different amount.
- RMD/RRIF withdrawals in excess of the spending need are counted as income for that year rather than reinvested.

### Icons and PWA

The app installs to a phone's Home Screen and opens offline. `public/` holds the icon set (`icon.svg` and `favicon.ico` for tabs, `apple-touch-icon.png` for iOS Home Screen and Safari favorites, `icon-192/512.png` and `icon-maskable-512.png` for the manifest), all generated by `scripts/icons.mjs` and kept out of Git LFS by `.gitattributes` (the deploy checks out without LFS, so an LFS-tracked icon ships as a text pointer) (needs Playwright's Chromium; rerun it to change the design, which is a stacked grow-then-draw-down balance in the dark theme's pre-tax/Roth/taxable colours). `manifest.webmanifest` uses relative URLs so it works under the GitHub Pages `BASE_PATH`. `public/sw.js` is a hand-written service worker, registered only in production builds by `src/utils/registerServiceWorker.ts`: pages are network-first (deploys show on the next online open), other files stale-while-revalidate, and the page posts the URLs it already loaded so the first visit is cached; on that message the worker also deletes cached `assets/` files the page didn't load (an older build's hashed files). Bump its `CACHE` name to drop everything cached. The `theme-color` meta follows the in-app theme (the inline script in `index.html` and `useTheme`).

### Tailwind v4

Uses `@tailwindcss/vite` plugin. Dark mode requires this CSS directive:
```css
@custom-variant dark (&:where(.dark, .dark *));
```

### Design system (`src/index.css`)

Two materials: results are typeset directly on the page like a paper; instruments float above it in "liquid glass". Light mode is bright neutral paper ("vellum") with daylight gradients, dark mode is honed slate with a cool bloom. The page light (`bg-page`) is what the glass blurs.

- **One family.** Inter (vendored variable font) sets everything: labels, controls, prose, table cells, chart axes and legends, and the display styles — the headline figure (`type-display`, 500), key-figure values (`type-figure`, 500), section/figure/dialog titles (`type-title`, 600) and the toolbar title (`type-brand`, 600). The display styles tighten letter-spacing because Inter is spaced for text sizes. No serif face and no italics anywhere.
- **Theme tokens, not `dark:` variants.** Colors are CSS variables with light values on `:root` and dark values on `.dark`, exposed to Tailwind via `@theme inline`: `text-ink` / `text-ink-2` / `text-ink-3`, `border-hair` / `border-hair-strong` / `border-rule` (the heavy rules above and below tables and key figures), `bg-well`, `bg-hover`, `bg-paper`, data colors (`text-pretax`, `text-roth`, `text-taxable`, `text-hsa`, `text-tax`, `text-social`, …) and `text-good` / `text-bad` / `text-warn` (status colours are darker than the matching data colours so they clear 4.5:1 for small text; every ink and status token must clear 4.5:1 on the paper). Components should not use Tailwind palette colors or `dark:`. The one exception is `PrintReport`, which always renders light and uses fixed `gray-*`/`white` classes. `.dark` is applied before first paint by an inline script in `index.html` that mirrors `useTheme`'s `readPreference`; keep the two in sync.
- **Type scale.** Use only the named sizes: `text-label` 11px (only via `type-label`, the uppercase overline above figures), `text-caption` 12px (hints, secondary lines, table headers), `text-ui` 13px (buttons, tabs, field labels, figure captions), `text-sm` 14px (the default: list rows, table cells, tooltips), `text-body` 15px (prose); `type-heading` is Inter 600 at 15px for sub-headings. No `text-[Npx]`, `text-xs`/`text-base`/`text-lg`…, or `font-bold` in components (PrintReport excepted). Inter weights are 400/500/600. `num` only sets tabular lining figures; it no longer changes the typeface. The font is vendored unmodified in `src/assets/fonts/` with its OFL license: Inter latin variable (`Inter-OFL.txt`).
- **Component classes.** `.glass` (instrument surfaces: 22px blur, lit rim, a thin dark bottom edge for thickness), `.glass-strong` (a modifier used as `glass glass-strong` for menus, dialogs, tooltips that float over content), `.key-figures` / `.key-figure` / `.key-figure-lens` (the ruled key-figures table and the glass lens `SummaryCards` slides behind the selected cell), `.field` / `.field-label` / `.field-hint` / `.field-error`, `.btn` + `.btn-primary` / `.btn-ghost` / `.btn-danger`, `.icon-btn`. `SegmentedControl` is the tab strip with the sliding glass lens; `Figure` is an on-page heading for charts and tables with a caption beneath.
- **Radii.** 20px for the inputs panel and dialogs, 16px for menus, 14px for the key-figure lens and chart tooltips, 12px for info tooltips and menu items, 8px for fields; buttons and segmented controls are pills. The toolbar is a fixed 26px rather than a pill so it holds its shape when it wraps to two rows below `lg`.
- **Key figures** use `formatCompactCurrency` (`src/utils/format.ts`: $14.5k, $1.44M); the headline figure keeps full digits. Chart axes use `formatAxisCurrency` ($2M, $150k) on a round scale from `niceTicks`, via `currencyAxisProps` in `chartTheme.ts`; Recharts' own "nice" domain is not applied consistently, so every currency axis sets `domain` and `ticks` explicitly.
- **Callouts and notes** (`Callout.tsx`, the methodology's limitations) are ruled remarks, not tinted cards: a 2px left rule and heading in the tone colour, body in ink, no fill. Nothing on the paper gets a filled box except formulas (`bg-well`).
- **Touch.** iOS Safari sends no click for a tap made while the page is changing (it takes the tap as a hover), and a results tab keeps the page changing for about two seconds while its charts animate in. So `SegmentedControl` options and the key figures activate through `useTap` (`src/hooks/useTap.ts`): a touch or pen selects on pointerup if it stayed within 10px and wasn't cancelled by a scroll, and the click that may follow is ignored; mouse and keyboard still use onClick. Use it for any control that must respond to quick repeated taps. The results tab and return scenario are `SettlingState`s (`src/hooks/settlingState.ts`), kept outside React state: a tap updates the live value, which only the strips (`SettlingSegmentedControl`), the scenario note (`LiveValue`) and the dim (`TabPanelFrame`) read, so it doesn't re-render `App`. `App` reads the settled value (`visibleTab`, `shownScenario` via `useSettledValue`), which follows `LENS_REST_MS` (340ms, when the lens is within 1% of its stop) after the last tap, as a transition a newer tap can interrupt; the results JSX (`tabContent`) is memoized on what it shows. Rendering a results tab, or re-rendering `App`, mid-slide froze the lens, and the lens's width is still keyed on the main thread. Controls also set `touch-action: manipulation` (base styles) against double-tap zoom, and `.seg-option` hover styles apply only under `(hover: hover)`, since on touch `:hover` sticks to the last option tapped.
- **Number fields** (`NumberInput`) show grouped thousands at rest ("150,000") and raw digits while focused; separators in typed input are ignored, k/m/b suffixes scale it ("150k", "1.5m"), and any other text keeps the previous value (`parseNumberInput` in `src/utils/parseNumber.ts`). Keyboard focus selects the whole value; a click places the caret. They commit on blur or Enter, not per keystroke.
- **Empty table cells** use an en dash (–), never a hyphen.

### Motion and disclosure components

Nothing snaps open or shut; everything eases, and stays mounted until its exit finishes.

- `Collapse` eases height to the measured content height (so it also follows content that changes size while open), clips only while moving, keeps children mounted until the close ends, and is `inert` when closed.
- `Modal` stays mounted until its scrim fades out, so callers keep feeding it the content it showed via `useRetained` (the last non-null value). While open it focuses its first action, traps Tab, closes on Escape or a scrim click, and returns focus on close. Render dialogs at the root, never inside `.glass`: `backdrop-filter` makes a containing block that traps `position: fixed`.
- The toolbar (`Layout`, `useToolbarCollapse`) folds its tab row away below `lg` while the page scrolls down and opens it on scrolling up, a tap on the bar, or keyboard focus. The fold is a `grid-template-rows` transition in `.toolbar-tabs`. The header's min-height is held at the open height, so the page doesn't move as it folds; without that, browsers' scroll anchoring answers the shift by scrolling, which reopens the bar in a loop.
- Never nest a glass surface (a menu, tooltip) inside another `.glass` element: a backdrop filter makes its element the backdrop for everything inside, so the inner one blurs only its parent and the page shows through unfrosted. The toolbar's glass is therefore an absolutely positioned layer behind its contents, with no z-index (a negative one cuts it off from the page), and the contents are positioned so they paint over it. `Tooltip` portals its bubble to `<body>` (fixed, `z-[60]`, placed from the icon's rect, kept 8px inside the viewport and flipped below the icon when there is no room above) for the same reason, since every info tooltip lives in the inputs panel's glass.
- Results tabs (`.tab-panel` in `App`, keyed by `visibleTab`): while a newly tapped tab waits for the lens (see Touch above), the old one dims to 35%; the new one rises and fades in when it mounts. Opacity and transform only, so the compositor runs them while the main thread builds the tab; the rise-in's fill is `backwards` so it lets go of opacity for the dim. A return-scenario change keeps the key and updates in place.
- `SidebarSection` is the inputs-panel accordion (one section open at a time, with a summary readout in its header).
- `lens.ts` holds the motion shared by `SegmentedControl` and the key-figure lens: each edge moves separately, springing through open space and settling without overshoot against the track's outer wall. The key-figure lens transitions its four edges in CSS. `SegmentedControl`'s lens is driven by `slideLens` with the Web Animations API: positioned by `transform` (its left edge's easing, run on the compositor, so it keeps sliding while the main thread builds a results tab) and sized by `width`, keyed frame by frame from both edges' easings so the right edge follows its own. Its ResizeObserver is created once: one re-created per selection reported at once and snapped the lens, cancelling the slide.
- `RetirementTimeline` measures its labels and stacks overlapping ones into rows; milestones at the same age merge ("Social Security and RMDs").
- `.popover` menus stay mounted and flip `visibility` after their fade. `prefers-reduced-motion` shortens every transition to ~0 (they still fire `transitionend`, which the unmount logic relies on), and `prefers-reduced-transparency` swaps glass for an opaque fill.

### Chart Components

Charts take no theme prop. `CHART_COLORS` (`src/utils/constants.ts`) values are `var(--…)` references and `src/components/chartTheme.ts` holds the shared axis, grid, cursor, legend, and tooltip styling (`AXIS_PROPS`, `LEGEND_PROPS`, `TOOLTIP_CLASS`, `LINE_CURSOR`, `BAR_CURSOR`), so SVG fills follow the theme through CSS. `currencyAxisProps(max)` must be given the largest *stacked* total, not the largest single series. Every chart takes an `animate` prop (see Print report above).
