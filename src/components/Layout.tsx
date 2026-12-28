import { type ReactNode, useEffect, useRef, useState } from 'react';
import { CountrySelector } from './CountrySelector';
import { TAX_DATA_YEAR } from '../utils/constants';
import { ExportMenu, type ExportMenuActions } from './ExportMenu';
import { PlanMenu, type PlanMenuProps } from './PlanMenu';
import { ThemeMenu } from './ThemeMenu';
import { useToolbarCollapse } from '../hooks/useToolbarCollapse';
import type { ThemePreference } from '../hooks/useTheme';

interface LayoutProps {
  children: ReactNode;
  /** Primary navigation, shown in the toolbar. */
  tabs?: ReactNode;
  themePreference: ThemePreference;
  isDarkMode: boolean;
  onThemeChange: (preference: ThemePreference) => void;
  onReset: () => void;
  exportActions: ExportMenuActions;
  planMenu: PlanMenuProps;
}

const ResetIcon = () => (
  <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
  </svg>
);

export function Layout({
  children,
  tabs,
  themePreference,
  isDarkMode,
  onThemeChange,
  onReset,
  exportActions,
  planMenu,
}: LayoutProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const { collapsed, expand, headerRef, barRef, tabsRowRef, tabsRef } = useToolbarCollapse(Boolean(tabs));

  // A tap on the folded bar opens it, unless it landed on one of its controls.
  const handleBarClick = (event: React.MouseEvent) => {
    if (!collapsed) return;
    if ((event.target as Element).closest('button, a, input, select, .popover')) return;
    expand();
  };

  useEffect(() => {
    if (!isMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setIsMenuOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMenuOpen]);

  return (
    // `no-print` hides the whole interactive app while the print report renders.
    <div className="no-print min-h-screen flex flex-col">
      {/* Keeps iOS from blurring the toolbar in the Home Screen app (see
          .status-bar-tint). Keyed by theme: WebKit can hold on to the colour
          it sampled for as long as the same element is there. */}
      <div key={isDarkMode ? 'dark' : 'light'} aria-hidden="true" className="status-bar-tint" />

      {/* Toolbar: a floating glass bar that page content scrolls beneath. It
          sticks 12px down rather than at the very top with 12px of padding:
          iOS Safari colours its status bar from a sticky or fixed element at
          the top edge, and for a transparent one it keeps the first colour it
          sampled, so the bar stayed in the old theme after a toggle.

          Below lg the tab strip has a row of its own, which folds away while
          scrolling down and comes back on scrolling up or a tap on the bar.
          The header keeps the bar's open height (useToolbarCollapse sets its
          min-height), so the page doesn't jump as the bar folds; the space
          left under a folded bar lets taps through to the page. */}
      <header
        ref={headerRef}
        data-collapsed={collapsed || undefined}
        className="toolbar sticky top-3 z-40 mt-3 px-3 sm:px-6 pointer-events-none"
      >
        <div
          ref={barRef}
          onClick={handleBarClick}
          className="relative pointer-events-auto max-w-7xl mx-auto flex flex-wrap items-center gap-x-4 py-1.5 pl-5 pr-1.5"
        >
          {/* The glass is a layer behind the bar's contents, not their parent:
              an element with a backdrop filter is the backdrop for everything
              inside it, so a menu nested in it blurred only the bar and showed
              the page through unfrosted. It takes no z-index (a negative one
              cut it off from the page it blurs); the contents are positioned
              so they paint over it. */}
          <div aria-hidden="true" className="glass glass-bar absolute inset-0 rounded-[26px]" />

          {/* The open plan sits under the title, so the bar needs no more
              width for it. */}
          <div className="relative min-w-0 flex-1 lg:flex-none lg:w-40 xl:w-52">
            <h1 className="type-brand text-ink whitespace-nowrap">Retirement Planner</h1>
            <PlanMenu {...planMenu} />
          </div>

          {/* Below lg the strip takes its own row. On a phone the tabs share
              the row's width (.toolbar-tabs in index.css), so all four show;
              only under 360px does it scroll sideways, with a mask fading the
              clipped edge so it reads as scrollable instead of cut off. */}
          {tabs && (
            // Keyboard focus reaching the folded strip opens it.
            <div ref={tabsRowRef} onFocus={expand} className="toolbar-tabs relative order-last w-[calc(100%+0.875rem)] -ml-3.5 lg:order-none lg:w-auto lg:ml-auto lg:mr-auto">
              <div>
                <nav
                  ref={tabsRef}
                  className="pt-1.5 pb-1 overflow-x-auto scrollbar-hide max-[359px]:pr-6 max-[359px]:[mask-image:linear-gradient(to_right,#000_calc(100%-2.25rem),transparent)] lg:pt-0 lg:pb-0 lg:overflow-visible"
                >
                  {tabs}
                </nav>
              </div>
            </div>
          )}

          {/* Desktop controls */}
          <div className="relative hidden md:flex items-center gap-1">
            <CountrySelector />
            <ExportMenu {...exportActions} />
            <button onClick={onReset} className="icon-btn hover:text-bad" title="Reset all data" aria-label="Reset all data">
              <ResetIcon />
            </button>
            <ThemeMenu preference={themePreference} isDark={isDarkMode} onChange={onThemeChange} />
          </div>

          {/* Mobile menu */}
          <div className="md:hidden relative" ref={menuRef}>
            <button
              onClick={() => setIsMenuOpen(open => !open)}
              className="icon-btn"
              aria-label="Menu"
              aria-expanded={isMenuOpen}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>

            <div
              data-open={isMenuOpen || undefined}
              className="popover glass glass-strong absolute right-0 mt-2 w-64 rounded-2xl p-1.5 z-50"
            >
              <div className="px-2.5 pt-1.5 pb-2.5">
                <CountrySelector />
              </div>
              <div className="my-1 border-t border-hair" />
              <ExportMenu {...exportActions} inline onAfterAction={() => setIsMenuOpen(false)} />
              <div className="my-1 border-t border-hair" />
              <button
                onClick={() => {
                  onReset();
                  setIsMenuOpen(false);
                }}
                className="w-full px-2.5 py-2 pointer-coarse:py-3 rounded-xl text-left text-sm text-ink hover:bg-hover flex items-center gap-3"
              >
                <ResetIcon />
                Reset all data
              </button>
              <div className="my-1 border-t border-hair" />
              <div className="px-2.5 pt-2 pb-1.5">
                <ThemeMenu preference={themePreference} isDark={isDarkMode} onChange={onThemeChange} inline />
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 pt-6 pb-12">{children}</main>

      <footer className="max-w-7xl w-full mx-auto px-3 sm:px-6 pb-8">
        <div className="border-t border-hair pt-5 flex items-start justify-between gap-4">
          <p className="text-caption text-ink-2 leading-relaxed max-w-2xl">
            This tool provides estimates only. Consult a financial advisor for personalized advice.
            Tax calculations use {TAX_DATA_YEAR} tax tables, indexed with your inflation assumption.
          </p>
          <a
            href="https://github.com/mjcrepeau/retirement-planner"
            target="_blank"
            rel="noopener noreferrer"
            className="icon-btn shrink-0 -mt-1.5"
            title="View on GitHub"
            aria-label="View on GitHub"
          >
            <svg className="w-[18px] h-[18px]" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.477 2 12c0 4.42 2.865 8.17 6.839 9.49.5.092.682-.217.682-.482 0-.237-.008-.866-.013-1.7-2.782.604-3.369-1.34-3.369-1.34-.454-1.156-1.11-1.464-1.11-1.464-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.831.092-.646.35-1.086.636-1.336-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.578 9.578 0 0112 6.836c.85.004 1.705.114 2.504.336 1.909-1.294 2.747-1.025 2.747-1.025.546 1.377.203 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.743 0 .267.18.578.688.48C19.138 20.167 22 16.418 22 12c0-5.523-4.477-10-10-10z" />
            </svg>
          </a>
        </div>
      </footer>
    </div>
  );
}
