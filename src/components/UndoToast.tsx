import { useEffect, useState } from 'react';
import { useRetained } from '../hooks/useRetained';

export interface UndoNotice {
  /** What happened, e.g. "Roth IRA deleted". */
  message: string;
  /** Unset for a notice of something that needs no undoing. */
  undo?: () => void;
}

interface UndoToastProps {
  notice: UndoNotice | null;
  onDismiss: () => void;
}

/** How long the offer stays up. It waits while the toast is hovered or focused. */
const SHOW_MS = 8000;

/**
 * A notice at the foot of the window after something was deleted or replaced,
 * with a button to put it back. A new notice replaces the one on show. The live
 * region stays mounted so screen readers announce each message.
 */
export function UndoToast({ notice, onDismiss }: UndoToastProps) {
  const shown = useRetained(notice);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = hovered || focused;

  useEffect(() => {
    if (!notice || held) return;
    const timer = window.setTimeout(onDismiss, SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [notice, held, onDismiss]);

  return (
    <div className="no-print fixed inset-x-0 bottom-0 z-50 flex justify-center px-3 pb-[calc(1rem+env(safe-area-inset-bottom))] pointer-events-none">
      <div
        className="toast glass glass-strong flex items-center gap-2 max-w-full rounded-2xl py-1.5 pl-4 pr-1.5"
        data-open={notice ? '' : undefined}
        inert={!notice}
        onPointerEnter={event => event.pointerType === 'mouse' && setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <span role="status" className="min-w-0 truncate text-sm text-ink">
          {shown?.message}
        </span>
        <button
          type="button"
          onClick={() => {
            notice?.undo?.();
            onDismiss();
          }}
          className="btn btn-ghost text-ink shrink-0"
        >
          {shown?.undo ? 'Undo' : 'OK'}
        </button>
      </div>
    </div>
  );
}
