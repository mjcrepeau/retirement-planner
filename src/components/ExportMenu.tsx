import { useEffect, useRef, useState } from 'react';

export interface ExportMenuActions {
  onExportPlan: () => void;
  /** Unset with a single plan. */
  onExportAll?: () => void;
  onImportFile: (file: File) => void;
  /** Unset when there is nothing to print (no accounts). */
  onPrintReport?: () => void;
}

interface ExportMenuProps extends ExportMenuActions {
  /** Renders as a full-width list instead of a dropdown (mobile menu). */
  inline?: boolean;
  onAfterAction?: () => void;
}

const ITEMS = [
  {
    id: 'export',
    label: 'Export this plan (.json)',
    description: 'A file with the numbers on screen',
    icon: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
      />
    ),
  },
  {
    id: 'exportAll',
    label: 'Export all plans (.json)',
    description: 'One file, for a backup or another device',
    icon: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
      />
    ),
  },
  {
    id: 'import',
    label: 'Import a file (.json)',
    description: 'Add its plans to yours',
    icon: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
      />
    ),
  },
  {
    id: 'print',
    label: 'Print / Save as PDF',
    description: 'Full report with charts and tables',
    icon: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"
      />
    ),
  },
] as const;

export function ExportMenu({
  onExportPlan,
  onExportAll,
  onImportFile,
  onPrintReport,
  inline = false,
  onAfterAction,
}: ExportMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const items = ITEMS.filter(
    item => (item.id !== 'exportAll' || onExportAll) && (item.id !== 'print' || onPrintReport)
  );

  const runAction = (id: (typeof ITEMS)[number]['id']) => {
    setIsOpen(false);
    if (id === 'export') {
      onExportPlan();
      onAfterAction?.();
    } else if (id === 'exportAll') {
      onExportAll?.();
      onAfterAction?.();
    } else if (id === 'import') {
      fileInputRef.current?.click();
    } else {
      onPrintReport?.();
      onAfterAction?.();
    }
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset so picking the same file twice still fires a change event.
    event.target.value = '';
    if (file) {
      onImportFile(file);
      onAfterAction?.();
    }
  };

  const hiddenInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept="application/json,.json"
      onChange={handleFileChange}
      className="hidden"
    />
  );

  if (inline) {
    return (
      <>
        {hiddenInput}
        {items.map(item => (
          <button
            key={item.id}
            onClick={() => runAction(item.id)}
            className="w-full px-2.5 py-2 pointer-coarse:py-3 rounded-xl text-left text-sm text-ink hover:bg-hover flex items-center gap-3"
          >
            <svg className="w-[18px] h-[18px] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              {item.icon}
            </svg>
            {item.label}
          </button>
        ))}
      </>
    );
  }

  return (
    <div className="relative" ref={containerRef}>
      {hiddenInput}
      <button
        onClick={() => setIsOpen(open => !open)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        title="Export or import plans"
        className="btn btn-ghost pl-3 pr-2.5"
      >
        <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
          />
        </svg>
        Export
        <svg
          className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      <div
        role="menu"
        data-open={isOpen || undefined}
        className="popover glass glass-strong absolute right-0 mt-2 w-72 rounded-2xl p-1.5 z-50"
      >
        {items.map(item => (
          <button
            key={item.id}
            role="menuitem"
            onClick={() => runAction(item.id)}
            className="w-full px-2.5 py-2 pointer-coarse:py-3 rounded-xl text-left hover:bg-hover flex items-start gap-3"
          >
            <svg
              className="w-[18px] h-[18px] mt-0.5 shrink-0 text-ink-2"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              {item.icon}
            </svg>
            <span>
              <span className="block text-sm font-medium text-ink">
                {item.label}
              </span>
              <span className="block text-caption text-ink-2">
                {item.description}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
