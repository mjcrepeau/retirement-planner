import { ReactNode } from 'react';

const WarningIcon = () => (
  <svg className="w-5 h-5 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
  </svg>
);

/**
 * A remark set in the margin of the page: a rule in the tone colour, the
 * title in that colour, the body in ink. No fill, so it reads as typeset
 * rather than as a card floating over the paper.
 */
export function Callout({ tone, title, children }: { tone: 'warn' | 'bad'; title: string; children: ReactNode }) {
  const toneClasses = tone === 'warn' ? 'border-warn text-warn' : 'border-bad text-bad';
  return (
    <div role="alert" className={`flex items-start gap-3 border-l-2 pl-4 py-0.5 ${toneClasses}`}>
      <WarningIcon />
      <div>
        <h4 className="text-body font-semibold">{title}</h4>
        <p className="text-body text-ink mt-0.5">{children}</p>
      </div>
    </div>
  );
}
