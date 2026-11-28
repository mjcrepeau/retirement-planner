import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { useDarkMode } from '../hooks/useLocalStorage';
import { SegmentedControl } from '../components/SegmentedControl';
import { SidebarSection } from '../components/SidebarSection';
import { Tooltip } from '../components/Tooltip';
import { NumberInput } from '../components/NumberInput';
import { Modal } from '../components/Modal';
import { Callout } from '../components/Callout';

/**
 * The living design-system reference, served at /design/. Everything here is
 * rendered with the app's own tokens, utilities and components, so it cannot
 * drift from the planner; contrast ratios are measured from the live CSS.
 */

const APP_URL = import.meta.env.BASE_URL;

// ---------------------------------------------------------------------------
// Tokens read from the live stylesheet
// ---------------------------------------------------------------------------

/** Re-renders whenever <html>'s class changes (the dark-mode toggle). */
function useThemeClass(): string {
  return useSyncExternalStore(
    onChange => {
      const observer = new MutationObserver(onChange);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
      return () => observer.disconnect();
    },
    () => document.documentElement.className,
  );
}

function readVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function luminance(hex: string): number | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const [r, g, b] = [0, 2, 4].map(i => {
    const v = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of a token against the paper, or null if either isn't a solid hex. */
function contrastOnPaper(token: string): number | null {
  const fg = luminance(readVar(token));
  const bg = luminance(readVar('--paper'));
  if (fg === null || bg === null) return null;
  return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
}

// ---------------------------------------------------------------------------
// Content
// ---------------------------------------------------------------------------

interface TypeRole {
  name: string;
  className: string;
  sample: string;
  spec: string;
  use: string;
}

const DISPLAY_ROLES: TypeRole[] = [
  { name: 'Display', className: 'type-display', sample: '$4,335,309', spec: 'CMU Serif 500 · 44 / 56px · tabular', use: 'The headline figure. One per page.' },
  { name: 'Figure', className: 'type-figure', sample: '$173.4k', spec: 'CMU Serif 500 · 28 / 30px · tabular', use: 'Values in the key-figures table.' },
  { name: 'Title', className: 'type-title', sample: 'Portfolio composition at retirement', spec: 'CMU Serif 500 · 22px', use: 'Section, figure and dialog titles.' },
  { name: 'Brand', className: 'type-brand', sample: 'Retirement Planner', spec: 'CMU Serif 500 · 19px', use: 'The toolbar title only.' },
];

const TEXT_ROLES: TypeRole[] = [
  { name: 'Heading', className: 'type-heading', sample: 'Tax & personal', spec: 'Inter 600 · 15 / 22px', use: 'Sub-headings within a section, list headers, callout titles.' },
  { name: 'Body', className: 'text-body', sample: 'Each year your balance grows by the return rate, then contributions are added.', spec: 'Inter 400 · 15 / 24px', use: 'Running prose: methodology, callouts, empty states.' },
  { name: 'Default', className: 'text-sm', sample: 'Company 401(k) · $150,000', spec: 'Inter 400–600 · 14 / 20px', use: 'List rows, table cells, tooltips, menus. The page default.' },
  { name: 'UI', className: 'text-ui font-medium', sample: 'Add account', spec: 'Inter 500 · 13 / 20px', use: 'Buttons, tabs, field labels, figure captions.' },
  { name: 'Caption', className: 'text-caption', sample: '≈ $6.0k in today’s dollars', spec: 'Inter 400 · 12 / 16px', use: 'Hints, secondary lines, table headers, chart ticks.' },
  { name: 'Label', className: 'type-label', sample: 'Monthly withdrawal', spec: 'Inter 600 · 11 / 16px · caps, +6% tracking', use: 'The overline above a figure. The only uppercase style.' },
];

const TYPE_RULES = [
  'Two families. Inter sets everything people read or operate; Computer Modern is display only.',
  'Computer Modern never goes below 18px and is never italic or bold. Its hairlines break up at small sizes.',
  'Inter uses three weights: 400 for text, 500 for controls and emphasis, 600 for headings and totals.',
  'Emphasise with weight or ink level, not italics, a new size or a new colour.',
  'Any number that can sit above another gets num (tabular lining figures) so columns align.',
  'Use the named sizes only. If a design needs a size that is not on the scale, the scale is wrong or the design is.',
];

interface ColorToken {
  token: string;
  name: string;
  use: string;
  /** Measure contrast against the paper (text colours). */
  text?: boolean;
}

const COLOR_GROUPS: { title: string; note: string; tokens: ColorToken[] }[] = [
  {
    title: 'Ink',
    note: 'Three levels of text. All three clear WCAG AA (4.5:1) on the paper, so ink-3 is still safe for small text.',
    tokens: [
      { token: '--ink', name: 'ink', use: 'Primary text and figures', text: true },
      { token: '--ink-2', name: 'ink-2', use: 'Secondary text, labels, captions', text: true },
      { token: '--ink-3', name: 'ink-3', use: 'Tertiary: shares, placeholders', text: true },
    ],
  },
  {
    title: 'Status',
    note: 'For text and icons that carry meaning. Darker than the matching data colours so they pass at small sizes.',
    tokens: [
      { token: '--good', name: 'good', use: 'Lasts, gains, positive change', text: true },
      { token: '--warn', name: 'warn', use: 'Needs attention', text: true },
      { token: '--bad', name: 'bad', use: 'Runs out, penalties, errors', text: true },
      { token: '--focus', name: 'focus', use: 'Focus rings, selection', text: true },
    ],
  },
  {
    title: 'Data',
    note: 'Chart series and account dots, referenced from CHART_COLORS. Used for marks, not for running text.',
    tokens: [
      { token: '--pretax', name: 'pretax', use: 'Traditional / RRSP' },
      { token: '--roth', name: 'roth', use: 'Roth / TFSA' },
      { token: '--taxable', name: 'taxable', use: 'Taxable brokerage' },
      { token: '--hsa', name: 'hsa', use: 'HSA' },
      { token: '--tax', name: 'tax', use: 'Taxes' },
      { token: '--social', name: 'social', use: 'Social Security / CPP' },
      { token: '--pension', name: 'pension', use: 'Pensions' },
      { token: '--other-income', name: 'other-income', use: 'Other income' },
      { token: '--tax-free', name: 'tax-free', use: 'Tax-free income' },
      { token: '--retirement-income', name: 'retirement-income', use: 'Retirement income' },
      { token: '--spending', name: 'spending', use: 'Spending target' },
      { token: '--locked', name: 'locked', use: 'Not yet withdrawable' },
    ],
  },
  {
    title: 'Lines and surfaces',
    note: 'Translucent ink, so they work on paper and on glass alike.',
    tokens: [
      { token: '--paper', name: 'paper', use: 'The page' },
      { token: '--rule', name: 'rule', use: 'Heavy rules above and below tables' },
      { token: '--hair-strong', name: 'hair-strong', use: 'Header rules, dividers' },
      { token: '--hair', name: 'hair', use: 'Row and cell hairlines' },
      { token: '--well', name: 'well', use: 'Recessed fields, formulas' },
      { token: '--hover', name: 'hover', use: 'Hover wash' },
    ],
  },
];

const RADII = [
  { size: '20px', use: 'Inputs panel, dialogs' },
  { size: '16px', use: 'Menus' },
  { size: '14px', use: 'Key-figure lens, chart tooltips' },
  { size: '12px', use: 'Info tooltips, menu items, formulas' },
  { size: '8px', use: 'Fields' },
  { size: '9999px', use: 'Buttons, segmented controls' },
];

const SECTIONS = [
  { id: 'principles', label: 'Principles' },
  { id: 'type', label: 'Type' },
  { id: 'color', label: 'Colour' },
  { id: 'surfaces', label: 'Surfaces' },
  { id: 'components', label: 'Components' },
  { id: 'results', label: 'Results' },
];

// ---------------------------------------------------------------------------
// Layout helpers
// ---------------------------------------------------------------------------

function Section({ id, title, intro, children }: { id: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-28 border-t border-hair pt-10">
      <h2 className="type-title text-ink">{title}</h2>
      {intro && <p className="mt-2 max-w-[68ch] text-body text-ink-2">{intro}</p>}
      <div className="mt-8">{children}</div>
    </section>
  );
}

function Specimen({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <p className="type-label mb-3">{label}</p>
      {children}
    </div>
  );
}

function TypeTable({ roles }: { roles: TypeRole[] }) {
  return (
    <div className="border-y-[1.5px] border-rule">
      {roles.map(role => (
        <div
          key={role.name}
          className="grid gap-x-8 gap-y-2 border-b border-hair py-5 last:border-b-0 md:grid-cols-[minmax(0,1fr)_16rem]"
        >
          <p className={`${role.className} min-w-0 text-ink`}>{role.sample}</p>
          <div className="text-ui">
            <p className="font-semibold text-ink">
              {role.name} <code className="ml-1 font-normal text-ink-2">.{role.className.split(' ')[0]}</code>
            </p>
            <p className="num text-ink-2">{role.spec}</p>
            <p className="mt-1 text-caption text-ink-2">{role.use}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function Swatch({ token, name, use, text }: ColorToken) {
  const ratio = text ? contrastOnPaper(token) : null;
  return (
    <div className="flex items-start gap-3">
      <span
        className="mt-0.5 h-9 w-9 shrink-0 rounded-lg shadow-[inset_0_0_0_0.5px_var(--hair-strong)]"
        style={{ background: `var(${token})` }}
        aria-hidden="true"
      />
      <div className="min-w-0 text-ui">
        <p className="font-semibold text-ink">
          {name}
          {ratio !== null && (
            <span className={`num ml-2 text-caption font-medium ${ratio >= 4.5 ? 'text-good' : 'text-bad'}`}>
              {ratio.toFixed(1)}:1
            </span>
          )}
        </p>
        <p className="num text-caption text-ink-2">{readVar(token)}</p>
        <p className="text-caption text-ink-2">{use}</p>
      </div>
    </div>
  );
}

const SunIcon = () => (
  <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
  </svg>
);

const MoonIcon = () => (
  <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
  </svg>
);

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function DesignSystem() {
  const [isDark, toggleDark] = useDarkMode();
  useThemeClass(); // re-measure the live tokens when the theme flips

  const [tab, setTab] = useState<'summary' | 'accumulation' | 'retirement'>('summary');
  const [view, setView] = useState<'income' | 'balances'>('income');
  const [openSection, setOpenSection] = useState<string | null>('accounts');
  const [balance, setBalance] = useState(150000);
  const [rate, setRate] = useState(0.05);
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 px-3 sm:px-6 pt-3">
        <div className="glass mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 rounded-[26px] px-5 py-3">
          <h1 className="type-brand mr-auto whitespace-nowrap text-ink">Design system</h1>
          <nav aria-label="Sections" className="flex flex-wrap gap-1">
            {SECTIONS.map(s => (
              <a key={s.id} href={`#${s.id}`} className="btn btn-ghost px-3">
                {s.label}
              </a>
            ))}
          </nav>
          <a href={APP_URL} className="btn btn-primary">
            Open planner
          </a>
          <button
            type="button"
            onClick={toggleDark}
            className="icon-btn"
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Light mode' : 'Dark mode'}
          >
            {isDark ? <SunIcon /> : <MoonIcon />}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-16 px-3 pb-24 pt-12 sm:px-6">
        <div>
          <p className="type-label">Retirement Planner</p>
          <h2 className="type-display mt-3 text-ink">Paper and glass</h2>
          <p className="mt-5 max-w-[62ch] text-body text-ink-2">
            The reference for how the planner looks and behaves. Everything on this page is rendered with the
            app’s own tokens and components, so what you see here is what ships. Toggle the theme to check both
            modes; contrast ratios are measured live.
          </p>
        </div>

        <Section id="principles" title="Principles">
          <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">
            {[
              ['Two materials', 'Results are typeset directly on the page, like a paper. Instruments (toolbar, inputs, buttons, menus, tooltips) float above it in glass. Never put results in a box or controls on bare paper.'],
              ['One reading face', 'Inter carries every label, control, sentence and table figure. Computer Modern appears only at display sizes, where its character reads as craft rather than noise.'],
              ['Calm hierarchy', 'Hierarchy comes from size steps on a fixed scale, three ink levels and three weights. No italics, no ad-hoc sizes, no palette colours in components.'],
              ['Numbers first', 'Figures use tabular lining digits so they align and do not jitter as values change. Compact figures ($14.5k) for scanning, full figures for the headline and on demand.'],
              ['Accessible by default', 'All text tokens clear 4.5:1 on the paper. Focus is always visible. Motion and transparency respect the user’s system settings.'],
              ['Nothing snaps', 'Disclosures ease open and stay mounted until their exit finishes. The glass lens springs through open space and settles against walls without overshoot.'],
            ].map(([title, body]) => (
              <div key={title}>
                <h3 className="type-heading">{title}</h3>
                <p className="mt-1 text-body text-ink-2">{body}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section
          id="type"
          title="Typography"
          intro="Two families, ten named styles. Display styles are Computer Modern Serif; everything else is Inter."
        >
          <div className="space-y-12">
            <Specimen label="Display · Computer Modern Serif">
              <TypeTable roles={DISPLAY_ROLES} />
            </Specimen>
            <Specimen label="Text · Inter">
              <TypeTable roles={TEXT_ROLES} />
            </Specimen>
            <Specimen label="Rules">
              <ol className="max-w-[72ch] list-decimal space-y-1.5 pl-5 text-body text-ink-2 marker:text-ink-3">
                {TYPE_RULES.map(rule => (
                  <li key={rule}>{rule}</li>
                ))}
              </ol>
            </Specimen>
            <Specimen label="Figures">
              <div className="grid gap-8 sm:grid-cols-2">
                <div>
                  <p className="text-caption text-ink-2 mb-2">Proportional (default)</p>
                  <div className="text-sm text-ink">
                    <p>$1,111,111</p>
                    <p>$8,888,888</p>
                  </div>
                </div>
                <div>
                  <p className="text-caption text-ink-2 mb-2">
                    Tabular, with <code>num</code>
                  </p>
                  <div className="num text-sm text-ink">
                    <p>$1,111,111</p>
                    <p>$8,888,888</p>
                  </div>
                </div>
              </div>
            </Specimen>
          </div>
        </Section>

        <Section
          id="color"
          title="Colour"
          intro={
            <>
              Components name a role, never a palette colour: <code>text-ink-2</code>, <code>border-hair</code>,{' '}
              <code>text-pretax</code>. Light and dark values live on <code>:root</code> and <code>.dark</code> in{' '}
              <code>src/index.css</code>.
            </>
          }
        >
          <div className="space-y-12">
            {COLOR_GROUPS.map(group => (
              <Specimen key={group.title} label={group.title}>
                <p className="mb-5 max-w-[72ch] text-ui text-ink-2">{group.note}</p>
                <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
                  {group.tokens.map(t => (
                    <Swatch key={t.token} {...t} />
                  ))}
                </div>
              </Specimen>
            ))}
          </div>
        </Section>

        <Section
          id="surfaces"
          title="Surfaces"
          intro="Glass is reserved for instruments. The page light behind it is what the blur refracts."
        >
          <div className="grid gap-6 md:grid-cols-3">
            <div className="glass rounded-[20px] p-5">
              <p className="type-heading">.glass</p>
              <p className="mt-1 text-ui text-ink-2">
                Toolbar and inputs panel. 22px blur, lit rim, a thin dark bottom edge for thickness.
              </p>
            </div>
            <div className="glass glass-strong rounded-2xl p-5">
              <p className="type-heading">.glass .glass-strong</p>
              <p className="mt-1 text-ui text-ink-2">
                Menus, dialogs and tooltips that float over content. Near-opaque so text stays legible.
              </p>
            </div>
            <div className="rounded-xl bg-well p-5">
              <p className="type-heading">bg-well</p>
              <p className="mt-1 text-ui text-ink-2">
                Recessed: fields and formulas. The only fill allowed on the paper.
              </p>
            </div>
          </div>

          <Specimen label="Radii" className="mt-12">
            <div className="flex flex-wrap gap-6">
              {RADII.map(r => (
                <div key={r.size} className="w-36">
                  <div
                    className="h-16 w-full bg-well shadow-[inset_0_0_0_1px_var(--hair-strong)]"
                    style={{ borderRadius: r.size === '9999px' ? 9999 : r.size }}
                  />
                  <p className="num mt-2 text-ui font-semibold text-ink">{r.size === '9999px' ? 'Pill' : r.size}</p>
                  <p className="text-caption text-ink-2">{r.use}</p>
                </div>
              ))}
            </div>
          </Specimen>
        </Section>

        <Section id="components" title="Components" intro="The building blocks for instruments, all rendered live.">
          <div className="grid gap-x-12 gap-y-14 lg:grid-cols-2">
            <Specimen label="Buttons">
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className="btn btn-primary">
                  Add account
                </button>
                <button type="button" className="btn btn-ghost">
                  Cancel
                </button>
                <button type="button" className="btn btn-danger">
                  Delete
                </button>
                <button type="button" className="icon-btn" aria-label="Toggle theme">
                  {isDark ? <SunIcon /> : <MoonIcon />}
                </button>
              </div>
              <p className="mt-3 text-caption text-ink-2">
                One primary action per surface. Ghost for secondary, danger only to confirm a destructive step.
              </p>
            </Specimen>

            <Specimen label="Segmented control">
              <div className="space-y-3">
                <SegmentedControl
                  label="Example tabs"
                  options={[
                    { id: 'summary', label: 'Summary' },
                    { id: 'accumulation', label: 'Accumulation' },
                    { id: 'retirement', label: 'Retirement' },
                  ]}
                  value={tab}
                  onChange={setTab}
                  className="w-fit"
                />
                <SegmentedControl
                  label="Example views"
                  size="sm"
                  options={[
                    { id: 'income', label: 'Income and spending' },
                    { id: 'balances', label: 'Remaining balances' },
                  ]}
                  value={view}
                  onChange={setView}
                  className="w-fit"
                />
              </div>
            </Specimen>

            <Specimen label="Fields">
              <div className="glass grid gap-4 rounded-[20px] p-5 sm:grid-cols-2">
                <div>
                  <label className="field-label" htmlFor="ds-balance">
                    Current balance
                  </label>
                  <NumberInput id="ds-balance" value={balance} onChange={setBalance} min={0} />
                  <p className="field-hint">Grouped at rest, raw digits while editing.</p>
                </div>
                <div>
                  <label className="field-label" htmlFor="ds-rate">
                    Return rate <Tooltip text="Expected average annual return before inflation." />
                  </label>
                  <NumberInput id="ds-rate" value={rate} onChange={setRate} isPercentage decimals={1} />
                </div>
                <div>
                  <label className="field-label" htmlFor="ds-type">
                    Account type
                  </label>
                  <select id="ds-type" className="field" defaultValue="401k">
                    <option value="401k">Traditional 401(k)</option>
                    <option value="roth">Roth IRA</option>
                    <option value="taxable">Taxable brokerage</option>
                  </select>
                </div>
                <div>
                  <label className="field-label" htmlFor="ds-age">
                    Retirement age
                  </label>
                  <input id="ds-age" className="field num" defaultValue="30" aria-invalid="true" />
                  <p className="field-error">Must be after your current age (35).</p>
                </div>
              </div>
            </Specimen>

            <Specimen label="Inputs-panel section">
              <div className="glass rounded-[20px] px-1.5 py-1">
                <SidebarSection
                  title="Investment accounts"
                  summary="$190,000"
                  isOpen={openSection === 'accounts'}
                  onToggle={() => setOpenSection(s => (s === 'accounts' ? null : 'accounts'))}
                >
                  <div className="flex items-center gap-3 py-1 pb-3">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-pretax" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-ink">Company 401(k)</div>
                      <div className="truncate text-caption text-ink-2">Traditional 401(k), from age 60</div>
                    </div>
                    <div className="text-right">
                      <div className="num text-sm font-medium text-ink">$150,000</div>
                      <div className="num text-caption text-ink-2">+$15,000/yr</div>
                    </div>
                  </div>
                </SidebarSection>
                <SidebarSection
                  title="Economic assumptions"
                  summary="3.0% inflation"
                  isOpen={openSection === 'assumptions'}
                  onToggle={() => setOpenSection(s => (s === 'assumptions' ? null : 'assumptions'))}
                >
                  <p className="pb-3 text-ui text-ink-2">One section open at a time, with a summary readout in its header.</p>
                </SidebarSection>
              </div>
            </Specimen>

            <Specimen label="Callouts">
              <div className="space-y-5">
                <Callout tone="warn" title="Check your ages">
                  Current age should be less than retirement age, which should be less than life expectancy.
                </Callout>
                <Callout tone="bad" title="Your portfolio runs out early">
                  It’s projected to run out at age 84, 6 years before your planned life expectancy.
                </Callout>
              </div>
              <p className="mt-3 text-caption text-ink-2">Ruled remarks, not tinted cards: no fill on the paper.</p>
            </Specimen>

            <Specimen label="Dialog">
              <button type="button" className="btn btn-primary" onClick={() => setModalOpen(true)}>
                Open dialog
              </button>
              <p className="mt-3 text-caption text-ink-2">
                Focuses its first action, traps Tab, closes on Escape or a scrim click, and returns focus.
              </p>
            </Specimen>
          </div>
        </Section>

        <Section
          id="results"
          title="Results on paper"
          intro="Results are typeset, not boxed: booktabs rules, hairlines, display serif for the figures that matter."
        >
          <div className="space-y-14">
            <Specimen label="Headline and key figures">
              <p className="type-label">Portfolio at retirement, age 65</p>
              <p className="type-display mt-2.5 text-ink">$4,335,309</p>
              <div className="key-figures mt-6">
                <div className="key-figures-grid grid-cols-2 md:grid-cols-4">
                  {[
                    ['Monthly withdrawal', '$14.5k', '≈ $6.0k today', 'text-ink'],
                    ['Annual withdrawal', '$173.4k', '≈ $71.4k today', 'text-ink'],
                    ['Portfolio lasts', 'Past 90', 'Never runs out', 'text-ink'],
                    ['Lifetime taxes', '$618.5k', '≈ $167.8k today', 'text-tax'],
                  ].map(([label, value, note, tone]) => (
                    <div key={label} className="key-figure grid grid-rows-subgrid row-span-3 content-start px-4 pb-3.5 pt-4 sm:px-5">
                      <span className="type-label">{label}</span>
                      <span className={`type-figure mb-1 mt-2.5 ${tone}`}>{value}</span>
                      <span className="num text-caption text-ink-2">{note}</span>
                    </div>
                  ))}
                </div>
              </div>
            </Specimen>

            <Specimen label="Table">
              <div className="overflow-x-auto">
                <table className="min-w-full border-y-[1.5px] border-rule text-sm">
                  <thead>
                    <tr className="border-b border-hair-strong">
                      {['Age', 'Withdrawals', 'Gross income', 'Total taxes', 'After-tax income'].map((h, i) => (
                        <th
                          key={h}
                          scope="col"
                          className={`px-2 py-2 align-bottom text-caption font-medium text-ink-2 ${i === 0 ? 'text-left' : 'text-right'}`}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      [65, 173412, 173412, 14989, 158423],
                      [66, 178614, 178614, 15421, 163193],
                      [67, 157240, 183972, 15980, 167992],
                    ].map(row => (
                      <tr key={row[0]} className="border-b border-hair last:border-b-0 hover:bg-hover">
                        {row.map((v, i) => (
                          <td
                            key={i}
                            className={`num px-2 py-2 ${i === 0 ? 'text-left text-ink' : 'text-right'} ${i === 3 ? 'text-tax' : 'text-ink'}`}
                          >
                            {i === 0 ? v : `$${v.toLocaleString('en-US')}`}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-ui text-ink-2">
                Heavy rules top and bottom, a hairline under the header, no verticals. Headers in caption weight 500,
                figures right-aligned and tabular. Empty cells take an en dash (–).
              </p>
            </Specimen>
          </div>
        </Section>
      </main>

      <footer className="mx-auto max-w-6xl px-3 pb-10 sm:px-6">
        <p className="border-t border-hair pt-5 text-caption text-ink-2">
          Source of truth: <code>src/index.css</code> (tokens, type, component classes) and{' '}
          <code>src/components/</code>. This page lives in <code>src/design/</code>.
        </p>
      </footer>

      <Modal
        open={modalOpen}
        title="Reset to defaults?"
        onClose={() => setModalOpen(false)}
        actions={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-danger" onClick={() => setModalOpen(false)}>
              Reset
            </button>
          </>
        }
      >
        This replaces your accounts, profile and assumptions with the starting example. It can’t be undone.
      </Modal>
    </div>
  );
}
