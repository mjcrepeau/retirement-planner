<div align="center">

<img src="public/icon.svg" width="88" alt="">

# Retirement Planner

See whether your savings will last, with taxes, benefits and rough markets taken into account.<br>
For the United States and Canada. Free, private, and runs entirely in your browser.

**[Open the app](https://mjcrepeau.github.io/retirement-planner/)** · [Features](docs/features.md) · [How it works](docs/how-it-works.md) · [Development](docs/development.md)

[![CI](https://github.com/mjcrepeau/retirement-planner/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mjcrepeau/retirement-planner/actions/workflows/ci.yml)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/summary-dark.webp">
  <img src="screenshots/summary-light.webp" alt="The Summary tab: a $1.79M portfolio at age 65 in today's dollars, monthly and annual spending, how long the money lasts, and a timeline from 35 to 90">
</picture>

## What it does

- **Projects your savings** account by account, with contributions, raises and employer matching.
- **Simulates retirement year by year**, drawing from pre-tax, Roth and taxable accounts in a tax-aware order and taking required minimum withdrawals.
- **Estimates your taxes**: US federal and a flat state rate, or Canadian federal and every province and territory, using 2027 tables indexed to inflation.
- **Counts your other income**, such as Social Security, CPP and OAS, pensions, rental income or part-time work.
- **Tests the plan against 1,000 simulated markets** to estimate the chance your money lasts, for a range of retirement ages.
- **Shows what would fix a plan that runs short**: retiring later, saving more or spending less.
- **Compares plans side by side**, up to three at a time.
- **Exports everything** as CSV, a printable report, or a plan file you can load again later.

Your plan stays in your browser's local storage: there is no account to create and no server to send it to. You can also [install the app](#install-it-as-an-app) on your phone or computer and use it offline.

## Screenshots

<table>
<tr>
<td width="50%">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/accumulation-dark.webp">
  <img src="screenshots/accumulation-light.webp" alt="Stacked area chart of account balances growing from age 35 to 65">
</picture>

**Growth** of each account up to retirement

</td>
<td width="50%">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/drawdown-dark.webp">
  <img src="screenshots/drawdown-light.webp" alt="Stacked area chart of account balances from age 65 to 90">
</picture>

**Drawdown** of each account through retirement

</td>
</tr>
<tr>
<td width="50%">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/income-dark.webp">
  <img src="screenshots/income-light.webp" alt="Bar chart of withdrawals and Social Security by year, with a line for income after tax">
</picture>

**Income** by source each year, before and after tax

</td>
<td width="50%">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/risk-dark.webp">
  <img src="screenshots/risk-light.webp" alt="Line chart of the chance the money lasts, rising with retirement age">
</picture>

**Risk**: the chance your money lasts, by retirement age

</td>
</tr>
</table>

## Install it as an app

Open [the app](https://mjcrepeau.github.io/retirement-planner/) in your browser, then:

- **iPhone or iPad (Safari)**: tap the menu button at the left end of the address bar (its icon has two short lines), then **Share**, **View More** and **Add to Home Screen**. On older versions, Share may be in the toolbar or under a **⋯** button, and you scroll down the share sheet instead of tapping View More. If there's an **Open as Web App** switch, leave it on.
- **Android (Chrome)**: tap the **⋮** menu, then **Add to Home screen** or **Install app**.
- **Mac (Safari)**: choose **File > Add to Dock**.
- **Windows, Mac or Linux (Chrome or Edge)**: click the install icon in the address bar, or look for the install option in the browser's menu.

After you've opened it once online, it also works offline.

The installed app may not show a plan you made in the browser, since some systems (iPhone and iPad included) store the two separately. To move your plans over, choose **Export > Export all plans (.json)** in the browser, then **Import a file (.json)** in the app.

## Run it locally

You'll need Node.js 20.19+ or 22.12+.

```bash
git clone https://github.com/mjcrepeau/retirement-planner.git
cd retirement-planner
npm install
npm run dev
```

Or with Docker, which serves the app at `http://localhost`:

```bash
docker compose up -d --build
```

Built with React 19, TypeScript, Vite, Tailwind CSS v4 and Recharts. See [Development](docs/development.md) for the project layout and tests.

## Accuracy and limitations

This project was built with [Claude](https://claude.com/claude-code). The calculations have an extensive test suite, but check any result yourself before relying on it.

Like any planner, it simplifies. For example, it doesn't optimize the withdrawal order or model Roth conversions, itemized deductions, or a spouse's separate retirement timeline. [How it works](docs/how-it-works.md#limitations) lists the assumptions and limitations.

**This tool provides estimates only and is not financial advice.** Tax laws change frequently and individual circumstances vary, so consult a qualified financial advisor about your own retirement.

## Contributors

- **bwillem** ([@bwillem](https://github.com/bwillem)) - Multi-country support (Canada)
- **Josh Smith** ([@smithgotsurf](https://github.com/smithgotsurf)) - Configurable account withdrawal age, Income Streams feature
- **Zebble** ([@Zebble](https://github.com/Zebble)) - Docker deployment fix
- **Nate Werner** ([@NateWerner](https://github.com/NateWerner)) - Designs for salary and raise modeling, fixed-payment pensions, and spending that changes by age ([#13](https://github.com/mjcrepeau/retirement-planner/pull/13))
- **Jack Southworth** ([@na2rboy](https://github.com/na2rboy)) - Cost basis fix for market drops just before retirement

## License

[MIT](LICENSE)
