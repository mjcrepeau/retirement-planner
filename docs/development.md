# Development

## Prerequisites
- Node.js 20.19+ or 22.12+ (required by Vite 7; CI uses Node 24)
- npm

## Commands

| Command | What it does |
|---------|--------------|
| `npm run dev` | Start the development server |
| `npm run build` | Type-check and build for production |
| `npm run preview` | Serve the production build |
| `npm run lint` | Run ESLint |
| `npm test` | Run every test suite |
| `npm run test:watch` | Re-run the calculation tests on change |

CI runs the tests, build and lint on every pull request. Pushes to `main` deploy to GitHub Pages.

## Docker

```bash
# Build and start in production mode
docker compose up -d --build

# Stop and remove container
docker compose down

# View logs
docker compose logs -f
```

The app will be available at `http://localhost`.

## Project structure

```
src/
├── components/     # React components: forms, charts, tables, results, print report
├── contexts/       # Country state and the switch-country dialog
├── countries/      # Tax rules, account types and benefits per country
│   ├── usa/
│   └── canada/
├── hooks/          # Calculation, persistence, theme and interaction hooks
├── types/          # Shared TypeScript types
├── utils/          # The calculation engine, plan library and formatting
│   └── export/     # CSV, plan files and the tables behind the print report
├── workers/        # Runs the risk simulations off the main thread
├── tests/          # Test suites
├── App.tsx         # Main application component
└── index.css       # Design system: theme tokens, glass, components
public/             # App icons, PWA manifest and service worker
scripts/            # App icon generator
docs/               # Reference documentation
screenshots/        # README images, in light and dark
```

Good places to start reading:

- `src/utils/projections.ts`: the years before retirement
- `src/utils/withdrawals.ts`: retirement, year by year
- `src/utils/riskModel.ts`: the simulated market histories
- `src/countries/index.ts`: the interface each country implements

[CLAUDE.md](../CLAUDE.md) covers the architecture and design system in depth.

## Testing

The suites in `src/tests/` are plain `tsx` scripts:

| Suite | Covers |
|-------|--------|
| `calculations.test.ts` | The engine: growth, withdrawals, taxes, benefits, contribution limits, spending |
| `invariants.test.ts` | Hundreds of seeded random plans, checked against properties every plan must satisfy |
| `provinces.test.ts` | Each province's tax and 65+ credits against an independent transcription of the published tables |
| `benefits.test.ts` | CPP and OAS, RRIF factors, RMD ages |
| `risk.test.ts` | Simulated market histories, the resulting chances and their wording |
| `plans.test.ts` | Named plans, plan files and comparisons |
| `export.test.ts` | CSV output, export tables, today's-dollar conversion, plan import and export |
| `storage.test.ts` | Saved-plan handling and number parsing |
| `format.test.ts` | Display helpers |
