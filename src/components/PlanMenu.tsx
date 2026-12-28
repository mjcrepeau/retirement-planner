import { useEffect, useRef, useState } from 'react';

export interface PlanMenuItem {
  id: string;
  name: string;
  /** "Edited", "Not saved" or "Canada, edited": what sets the plan apart. */
  note?: string;
}

export interface PlanMenuProps {
  plans: PlanMenuItem[];
  openId: string;
  /** The open plan has changes that aren't in its saved version. */
  edited: boolean;
  /** The open plan has never been saved under a name. */
  neverSaved: boolean;
  onSwitch: (id: string) => void;
  onSave: () => void;
  onSaveAsNew: () => void;
  onRevert: () => void;
  onCompare: () => void;
  onNew: () => void;
  onRename: () => void;
  onDelete: () => void;
}

const ITEM = 'w-full px-2.5 py-2 pointer-coarse:py-3 rounded-xl text-left text-sm text-ink hover:bg-hover flex items-center gap-3';

/** The open plan's name in the toolbar, and the menu of plans under it. */
export function PlanMenu({
  plans,
  openId,
  edited,
  neverSaved,
  onSwitch,
  onSave,
  onSaveAsNew,
  onRevert,
  onCompare,
  onNew,
  onRename,
  onDelete,
}: PlanMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setIsOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const open = plans.find(plan => plan.id === openId);
  const status = !edited ? null : neverSaved ? 'Not saved' : 'Edited';

  const actions: { label: string; run: () => void; danger?: boolean }[][] = [
    neverSaved
      ? [{ label: 'Save plan…', run: onSave }]
      : edited
        ? [
            { label: 'Save', run: onSave },
            { label: 'Save as new plan…', run: onSaveAsNew },
            { label: 'Revert to saved', run: onRevert },
          ]
        : [{ label: 'Duplicate…', run: onSaveAsNew }],
    [
      { label: 'Compare plans', run: onCompare },
      { label: 'New plan', run: onNew },
      ...(neverSaved ? [] : [{ label: 'Rename…', run: onRename }]),
      { label: 'Delete plan', run: onDelete, danger: true },
    ],
  ];

  const choose = (run: () => void) => {
    setIsOpen(false);
    // Before the action, so a dialog it opens hands focus back here.
    buttonRef.current?.focus({ preventScroll: true });
    run();
  };

  return (
    <div className="relative min-w-0" ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setIsOpen(value => !value)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={`Plan: ${open?.name}${status ? `, ${status.toLowerCase()}` : ''}`}
        className="plan-button group flex items-center gap-1 max-w-full rounded-md text-ui font-medium text-ink-2 hover:text-ink"
      >
        <span className="truncate">{open?.name}</span>
        {status && <span className="shrink-0 whitespace-nowrap text-focus">· {status}</span>}
        <svg
          className={`w-3.5 h-3.5 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      <div
        role="menu"
        aria-label="Plans"
        data-open={isOpen || undefined}
        className="popover popover-left glass glass-strong absolute left-0 -ml-2.5 mt-3 w-72 max-w-[calc(100vw-2.5rem)] rounded-2xl p-1.5 z-50"
      >
        <div className="max-h-[40vh] overflow-y-auto">
          {plans.map(plan => {
            const selected = plan.id === openId;
            return (
              <button
                key={plan.id}
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => choose(() => !selected && onSwitch(plan.id))}
                className={ITEM}
              >
                <span className="flex-1 min-w-0">
                  <span className="block truncate font-medium">{plan.name}</span>
                  {plan.note && <span className="block text-caption text-ink-2">{plan.note}</span>}
                </span>
                {selected && (
                  <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
        {actions.map((group, i) => (
          <div key={i} className="mt-1 pt-1 border-t border-hair">
            {group.map(({ label, run, danger }) => (
              <button
                key={label}
                role="menuitem"
                onClick={() => choose(run)}
                className={`${ITEM} ${danger ? 'hover:text-bad' : ''}`}
              >
                {label}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
