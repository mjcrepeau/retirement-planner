import { createPortal } from 'react-dom';
import { Modal } from './Modal';

interface DiscardChangesDialogProps {
  open: boolean;
  /** What is being edited, e.g. "Roth IRA". */
  name: string;
  onKeep: () => void;
  onDiscard: () => void;
}

/**
 * Asked when another item's Edit is tapped while the open form has unsaved
 * changes. Portalled to the body: the lists that use it sit inside the inputs
 * panel's glass, which would trap a fixed dialog.
 */
export function DiscardChangesDialog({ open, name, onKeep, onDiscard }: DiscardChangesDialogProps) {
  return createPortal(
    <div className="no-print">
      <Modal
        open={open}
        title="Discard your changes?"
        onClose={onKeep}
        actions={
          <>
            <button onClick={onKeep} className="btn btn-ghost">Keep editing</button>
            <button onClick={onDiscard} className="btn btn-danger">Discard changes</button>
          </>
        }
      >
        <p>Your changes to {name} haven't been saved.</p>
      </Modal>
    </div>,
    document.body
  );
}
