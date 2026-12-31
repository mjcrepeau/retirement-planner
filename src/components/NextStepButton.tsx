import type { ReactNode } from 'react';

/**
 * A step onward from a result ("See the risk by retirement age"): link-coloured
 * with an arrow, so it reads as something to tap rather than as a caption.
 */
export function NextStepButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="btn btn-link -ml-3.5">
      {/* One inline run, so if the label wraps the arrow stays after its last word. */}
      <span>
        {children}
        <svg
          className="inline-block w-3.5 h-3.5 ml-1 align-[-0.125em]"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M9 5l7 7-7 7" />
        </svg>
      </span>
    </button>
  );
}
