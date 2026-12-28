/** Space (px) left between the toolbar and whatever is scrolled up to it. */
const MARGIN = 12;

let programmatic = false;

/**
 * True once after `scrollPageTo` moved the page. The toolbar reads it so a
 * scroll the app made (after a tab was tapped, say) doesn't fold the tab row,
 * as the reader's own scrolling down does.
 */
export function takeProgrammaticScroll(): boolean {
  const was = programmatic;
  programmatic = false;
  return was;
}

function scrollPageTo(top: number, behavior: ScrollBehavior = 'instant') {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const target = Math.max(0, Math.min(top, max));
  if (Math.abs(target - window.scrollY) < 1) return;
  programmatic = true;
  window.scrollTo({ top: target, behavior });
}

/** The y below which the page isn't covered by the toolbar at its open height. */
export function toolbarBottom(): number {
  const header = document.querySelector<HTMLElement>('header.toolbar');
  if (!header) return MARGIN;
  // Sticky at 12px; its min-height is held at the open height while it folds.
  return parseFloat(getComputedStyle(header).top) + header.offsetHeight + MARGIN;
}

/**
 * Bring the top of `element` into view if it is off screen: above the visible
 * area (under the toolbar), or below `lowest`, a share of the window's height.
 * Inside the inputs panel, which scrolls on its own on wide screens, the panel
 * scrolls instead of the page.
 */
export function revealTop(element: HTMLElement, lowest = 0.6) {
  const top = element.getBoundingClientRect().top;
  const panel = element.closest<HTMLElement>('.inputs-scroll');
  if (panel && panel.scrollHeight > panel.clientHeight && getComputedStyle(panel).overflowY === 'auto') {
    const bounds = panel.getBoundingClientRect();
    if (top < bounds.top || top > bounds.top + bounds.height * lowest) {
      panel.scrollTop += top - bounds.top - MARGIN;
    }
    return;
  }
  const start = toolbarBottom();
  if (top < start - 1 || top > window.innerHeight * lowest) scrollPageTo(window.scrollY + top - start);
}
