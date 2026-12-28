import { revealTop } from './pageScroll';

/**
 * After a submit that failed validation, take the reader to the first field in
 * error. The submit button is at the foot of the form, so on a phone the
 * message can be a full screen up, where the tap seemed to do nothing.
 */
export function focusFirstInvalid(form: HTMLFormElement) {
  // Once the errors have rendered (and a closed Advanced section has opened).
  requestAnimationFrame(() => {
    const field = form.querySelector<HTMLElement>('[aria-invalid="true"]');
    const target = field ?? form.querySelector<HTMLElement>('.field-error');
    if (!target) return;
    // Scroll to the field's block, so its label shows as well.
    revealTop(field?.closest('div') ?? target);
    field?.focus({ preventScroll: true });
  });
}
