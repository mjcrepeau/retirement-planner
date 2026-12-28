import { ReactNode } from 'react';

interface FigureProps {
  title: string;
  /** One sentence set under the figure, as a paper captions a plot. */
  caption?: string;
  /** Controls aligned to the right of the title. */
  actions?: ReactNode;
  /** Makes the title a button that shows and hides the content. */
  disclosure?: { open: boolean; onToggle: () => void };
  children: ReactNode;
}

/**
 * A chart or table set directly on the page (no card). Results are read on
 * the paper; only controls float above it in glass.
 */
export function Figure({ title, caption, actions, disclosure, children }: FigureProps) {
  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 mb-4">
        <h3 className="type-title text-ink">
          {disclosure ? (
            <button
              type="button"
              onClick={disclosure.onToggle}
              aria-expanded={disclosure.open}
              className="group -mx-2 -my-1.5 px-2 py-1.5 rounded-xl flex items-center gap-2 text-left hover:bg-hover transition-colors"
            >
              {title}
              <svg
                className={`w-5 h-5 shrink-0 text-ink-2 group-hover:text-ink transition-transform ${disclosure.open ? 'rotate-180' : ''}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
          ) : (
            title
          )}
        </h3>
        {actions}
      </div>
      {children}
      {caption && <p className="text-ui text-ink-2 mt-3 max-w-[72ch]">{caption}</p>}
    </section>
  );
}
