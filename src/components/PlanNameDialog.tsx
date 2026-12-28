import { useId, useState } from 'react';
import { MAX_PLAN_NAME, cleanPlanName } from '../utils/savedPlans';
import { Modal } from './Modal';

export interface NameRequest {
  /** Tells one request from the next. */
  id: string;
  title: string;
  /** Text above the field, if the title doesn't say enough. */
  hint?: string;
  action: string;
  initial: string;
  /** The plan being named, whose own name isn't taken. */
  exceptId?: string;
  onSubmit: (name: string) => void;
}

interface PlanNameDialogProps {
  request: NameRequest;
  open: boolean;
  /** Whether another plan already has the name. */
  isTaken: (name: string) => boolean;
  onClose: () => void;
}

/** Asks for a plan's name. Key it by request, so each one starts afresh. */
export function PlanNameDialog({ request, open, isTaken, onClose }: PlanNameDialogProps) {
  const formId = useId();
  const inputId = useId();
  const [name, setName] = useState(request.initial);
  const [error, setError] = useState<string | null>(null);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = cleanPlanName(name);
    if (!cleaned) setError('Enter a name.');
    else if (isTaken(cleaned)) setError('Another plan already has this name.');
    else request.onSubmit(cleaned);
  };

  return (
    <Modal
      open={open}
      title={request.title}
      onClose={onClose}
      actions={
        <>
          <button type="button" onClick={onClose} className="btn btn-ghost">Cancel</button>
          <button type="submit" form={formId} className="btn btn-primary">{request.action}</button>
        </>
      }
    >
      {request.hint && <p className="mb-3">{request.hint}</p>}
      <form id={formId} onSubmit={submit} noValidate>
        <label className="field-label" htmlFor={inputId}>Plan name</label>
        <input
          id={inputId}
          type="text"
          value={name}
          maxLength={MAX_PLAN_NAME}
          autoComplete="off"
          onChange={event => {
            setName(event.target.value);
            setError(null);
          }}
          onFocus={event => event.target.select()}
          aria-invalid={error !== null}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className="field"
        />
        {error && <p id={`${inputId}-error`} className="field-error">{error}</p>}
      </form>
    </Modal>
  );
}
