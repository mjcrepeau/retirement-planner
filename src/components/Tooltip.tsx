import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface TooltipProps {
  text: string;
}

/** Gap between the icon and the bubble, and the bubble's margin from the viewport edges. */
const GAP = 8;
const EDGE = 8;

/**
 * An info icon with a glass bubble: shown while a mouse hovers it, toggled by a
 * tap or click (and Enter/Space), closed by Escape or a tap elsewhere.
 *
 * The bubble is portalled to <body> and positioned fixed from the icon's
 * rect. Rendered in place, it sat inside the inputs panel's glass, and a
 * backdrop filter is the backdrop for everything inside it, so the bubble
 * blurred only the panel and the page showed through it unfrosted. Out at the
 * root it frosts whatever is beneath, escapes the panel's clipping, and can
 * be kept on screen: it centres over the icon, shifts in from the viewport
 * edges, and flips below the icon when there is no room above.
 */
export function Tooltip({ text }: TooltipProps) {
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const bubbleRef = useRef<HTMLSpanElement>(null);
  const id = useId();
  const isVisible = pinned || hovered;

  const place = useCallback(() => {
    const trigger = triggerRef.current;
    const bubble = bubbleRef.current;
    if (!trigger || !bubble) return;
    const anchor = trigger.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = bubble;
    const viewportWidth = document.documentElement.clientWidth;
    const centred = anchor.left + anchor.width / 2 - width / 2;
    const left = Math.min(Math.max(centred, EDGE), viewportWidth - width - EDGE);
    const above = anchor.top - GAP - height;
    const top = above >= EDGE ? above : anchor.bottom + GAP;
    setPosition(prev => (prev && prev.left === left && prev.top === top ? prev : { left, top }));
  }, []);

  // Place before paint when shown, and follow the icon while the page or the
  // panel scrolls, or the window resizes.
  useLayoutEffect(() => {
    if (!isVisible) return;
    place();
    window.addEventListener('scroll', place, { capture: true, passive: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, { capture: true });
      window.removeEventListener('resize', place);
    };
  }, [isVisible, place]);

  useEffect(() => {
    if (!pinned) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!triggerRef.current?.contains(event.target as Node)) setPinned(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPinned(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [pinned]);

  return (
    <span className="relative inline-block ml-1">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setPinned(open => !open)}
        onPointerEnter={event => event.pointerType === 'mouse' && setHovered(true)}
        onPointerLeave={event => event.pointerType === 'mouse' && setHovered(false)}
        className="relative after:absolute after:-inset-1.5 inline-grid place-items-center w-4 h-4 rounded-full text-ink-3 hover:text-ink cursor-pointer align-[-2px]"
        aria-label="More information"
        aria-describedby={isVisible ? id : undefined}
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" strokeWidth={1.8} />
          <path strokeLinecap="round" strokeWidth={1.8} d="M12 11v5M12 8h.01" />
        </svg>
      </button>
      {createPortal(
        <span
          ref={bubbleRef}
          id={id}
          role="tooltip"
          data-open={isVisible && position ? '' : undefined}
          style={position ? { left: position.left, top: position.top } : { left: 0, top: 0 }}
          className="tooltip no-print glass glass-strong fixed z-[60] w-56 max-w-[calc(100vw-16px)] px-3 py-2 rounded-xl text-sm leading-snug text-ink text-left whitespace-normal pointer-events-none"
        >
          {text}
        </span>,
        document.body
      )}
    </span>
  );
}
