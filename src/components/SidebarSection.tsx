import { ReactNode, useId } from 'react';
import { Collapse } from './Collapse';

interface SidebarSectionProps {
  /** For code that scrolls the section into view. */
  id?: string;
  title: string;
  /** Short state readout shown beside the title, e.g. the total balance. */
  summary?: string;
  isOpen: boolean;
  onToggle: () => void;
  /** Keep the content mounted while closed (sections with an edit form). */
  keepMounted?: boolean;
  children: ReactNode;
}

export function SidebarSection({ id, title, summary, isOpen, onToggle, keepMounted, children }: SidebarSectionProps) {
  const contentId = useId();

  return (
    <div id={id} className="border-b border-hair last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        aria-controls={contentId}
        className="w-full flex items-center gap-3 px-3 py-3 rounded-[14px] text-left hover:bg-hover transition-colors"
      >
        <span className="text-sm font-semibold text-ink">{title}</span>
        {summary && (
          <span className="ml-auto num text-ui text-ink-2 truncate">{summary}</span>
        )}
        <svg
          className={`w-3.5 h-3.5 shrink-0 text-ink-3 transition-transform ${summary ? '' : 'ml-auto'} ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      <Collapse open={isOpen} id={contentId} keepMounted={keepMounted}>
        <div className="px-3 pt-1 pb-4">{children}</div>
      </Collapse>
    </div>
  );
}
