import { useCallback, useLayoutEffect, useRef } from 'react';
import { currentLensSpan, slideLens } from './lens';
import { useTap } from '../hooks/useTap';

interface SegmentedControlProps<T extends string> {
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  /** Accessible name for the tab list. */
  label: string;
  size?: 'md' | 'sm';
  className?: string;
}

/**
 * Tab strip with an underline that slides to the selected option.
 *
 * The underline is placed from the selected label's measured offset, so it
 * follows label width changes (font load, resize) without hard-coded sizes.
 * It slides only between selections, not on its first placement (so it
 * doesn't sweep in from the left edge on mount) or when the strip resizes.
 * Its two edges move independently, so arriving at the first or last option
 * it squashes against the end of the strip rather than overshooting past it.
 * slideLens runs the travel on the compositor, so it stays smooth while the
 * page is busy rendering the selection.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  size = 'md',
  className = '',
}: SegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef(new Map<T, HTMLButtonElement>());
  const labelRefs = useRef(new Map<T, HTMLSpanElement>());
  const underlineRef = useRef<HTMLSpanElement>(null);
  // The option the underline was last placed on; null until its first placement.
  const placedFor = useRef<T | null>(null);
  // Touch selects on finger-up: iOS drops the click for taps made while the
  // page is still changing, as it is for a while after a results tab opens.
  const tap = useTap();

  const index = options.findIndex(o => o.id === value);
  const count = options.length;

  const place = useCallback(
    (slide: boolean) => {
      const text = labelRefs.current.get(value);
      const underline = underlineRef.current;
      if (!underline) return;
      // Nothing selected (the results show something no tab stands for).
      if (!text) {
        underline.removeAttribute('data-placed');
        placedFor.current = null;
        return;
      }
      // Measured from the strip, the label's nearest positioned ancestor.
      const to = { left: text.offsetLeft, width: text.offsetWidth };
      const from = slide && placedFor.current !== null ? currentLensSpan(underline) : null;
      slideLens(underline, from, to, { left: index === 0, right: index === count - 1 });
      placedFor.current = value;
      underline.setAttribute('data-placed', '');
    },
    [value, index, count]
  );

  // Slide when the selection changes.
  useLayoutEffect(() => {
    place(placedFor.current !== null && placedFor.current !== value);
  }, [place, value]);

  // Re-place, without a slide, when the strip resizes or the web font swaps
  // in. Set up once, reading the latest `place`: a ResizeObserver reports as
  // soon as it starts observing, so one re-created per selection snapped the
  // underline into place and cancelled its slide.
  const placeRef = useRef(place);
  useLayoutEffect(() => {
    placeRef.current = place;
  }, [place]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let width = -1;
    const observer = new ResizeObserver(() => {
      if (container.offsetWidth === width) return;
      width = container.offsetWidth;
      placeRef.current(false);
    });
    observer.observe(container);
    document.fonts?.ready.then(() => placeRef.current(false));
    return () => observer.disconnect();
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = options[(Math.max(index, 0) + step + options.length) % options.length];
    onChange(next.id);
    buttonRefs.current.get(next.id)?.focus();
  };

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={label}
      onKeyDown={handleKeyDown}
      className={`seg ${size === 'sm' ? 'seg-sm' : ''} w-max ${className}`}
    >
      <span ref={underlineRef} aria-hidden="true" className="seg-underline" />
      {options.map(option => {
        const selected = option.id === value;
        const focusable = selected || (index === -1 && option === options[0]);
        return (
          <button
            key={option.id}
            ref={el => {
              if (el) buttonRefs.current.set(option.id, el);
              else buttonRefs.current.delete(option.id);
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={focusable ? 0 : -1}
            {...tap(option.id, () => onChange(option.id))}
            className="seg-option"
          >
            <span
              ref={el => {
                if (el) labelRefs.current.set(option.id, el);
                else labelRefs.current.delete(option.id);
              }}
            >
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
