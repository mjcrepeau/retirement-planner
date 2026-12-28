import { useCallback, useRef } from 'react';
import { revealTop } from '../utils/pageScroll';

/**
 * Focus and scrolling for a list whose items are edited in a form that opens
 * above them (accounts, income streams).
 *
 * The form opens where the list starts, which can be off screen when Edit was
 * tapped far down, and closing it takes most of a screen out of the page above
 * the reader. So opening scrolls to the form and moves focus into it, and
 * closing scrolls back to the list and returns focus to the button that opened
 * it.
 *
 * Spread `rootProps` on the list's wrapper and `headingProps` on the form's
 * heading. Mark the Add button with `data-add` and Edit buttons with
 * `data-edit={id}`.
 */
export function useListForm() {
  const rootRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // After the render the caller's state change causes.
  const afterRender = (run: () => void) => requestAnimationFrame(() => requestAnimationFrame(run));

  const opened = useCallback(() => {
    afterRender(() => {
      const heading = headingRef.current;
      if (!rootRef.current || !heading) return;
      revealTop(rootRef.current);
      // With a mouse and keyboard, straight to the first field. On touch that
      // would throw up the on-screen keyboard, so only the heading, which
      // still has a screen reader announce the form.
      const field = window.matchMedia('(pointer: fine)').matches
        ? heading.parentElement?.querySelector<HTMLElement>('input, select')
        : null;
      (field ?? heading).focus({ preventScroll: true });
    });
  }, []);

  /** `editedId` is the item the form was editing; undefined for a new one. */
  const closed = useCallback((editedId?: string) => {
    afterRender(() => {
      const root = rootRef.current;
      if (!root) return;
      revealTop(root);
      const target =
        editedId === undefined
          ? root.querySelector<HTMLElement>('[data-add]')
          : [...root.querySelectorAll<HTMLElement>('[data-edit]')].find(el => el.dataset.edit === editedId);
      (target ?? root).focus({ preventScroll: true });
    });
  }, []);

  /** After a deletion takes the focused button away. */
  const focusList = useCallback(() => rootRef.current?.focus({ preventScroll: true }), []);

  return {
    rootProps: { ref: rootRef, tabIndex: -1, className: 'outline-none' },
    headingProps: { ref: headingRef, tabIndex: -1 },
    opened,
    closed,
    focusList,
  };
}
