import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { takeProgrammaticScroll } from '../utils/pageScroll';

/** How far (px) the page must move one way before the bar folds or opens. */
const SCROLL_THRESHOLD = 8;
/** Near the top of the page the bar is always open. */
const TOP_ZONE = 64;
/** Tailwind's lg, from which the tabs sit inline and the bar never folds. */
const WIDE = '(min-width: 64rem)';

/**
 * Folds the toolbar's tab row away while the page scrolls down and brings it
 * back when it scrolls up (CSS does the folding, and only below lg, where the
 * tabs have a row of their own).
 *
 * The header's min-height is held at the bar's open height so that folding
 * the bar doesn't move the page under it. Without that, the content would
 * jump up by a row, and browsers that anchor scrolling would answer the jump
 * by scrolling up, which would open the bar again. The open height is taken
 * from parts that stay put while the row folds (the row's top edge, the tab
 * strip's own height and the bar's bottom padding), so it holds steady and
 * can be re-measured on every resize, mid-animation included.
 */
export function useToolbarCollapse(enabled: boolean) {
  const [collapsed, setCollapsed] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const tabsRowRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLElement>(null);

  const expand = useCallback(() => setCollapsed(false), []);

  useEffect(() => {
    if (!enabled) return;
    let anchor = window.scrollY;
    let frame = 0;

    const update = () => {
      frame = 0;
      // Clamp out iOS overscroll, whose bounce back would read as a scroll up.
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const y = Math.min(Math.max(window.scrollY, 0), Math.max(max, 0));
      // A scroll the app made itself leaves the bar open.
      if (takeProgrammaticScroll()) {
        setCollapsed(false);
        anchor = y;
        return;
      }
      if (y <= TOP_ZONE) {
        setCollapsed(false);
        anchor = y;
        return;
      }
      const delta = y - anchor;
      if (Math.abs(delta) < SCROLL_THRESHOLD) return;
      setCollapsed(delta > 0);
      anchor = y;
    };

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [enabled]);

  useLayoutEffect(() => {
    const header = headerRef.current;
    const bar = barRef.current;
    const row = tabsRowRef.current;
    const tabs = tabsRef.current;
    if (!header || !bar) return;
    if (!row || !tabs) {
      header.style.minHeight = '';
      return;
    }
    const wide = window.matchMedia(WIDE);
    const reserve = () => {
      const open = wide.matches
        ? bar.offsetHeight
        : row.offsetTop + tabs.offsetHeight + parseFloat(getComputedStyle(bar).paddingBottom);
      header.style.minHeight = `${open}px`;
    };
    reserve();
    const observer = new ResizeObserver(reserve);
    observer.observe(bar);
    observer.observe(tabs);
    return () => {
      observer.disconnect();
      header.style.minHeight = '';
    };
  }, [enabled]);

  return { collapsed: enabled && collapsed, expand, headerRef, barRef, tabsRowRef, tabsRef };
}
