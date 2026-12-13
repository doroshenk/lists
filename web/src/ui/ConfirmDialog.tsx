import { useEffect, useRef, type ReactNode } from 'react';

interface ConfirmDialogProps {
  question: string;
  detail: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Goes under the detail, such as a box to type into. */
  children?: ReactNode;
  /** Until whatever is asked for is done. */
  confirmDisabled?: boolean;
}

/** Asks before doing something that cannot be undone. */
export function ConfirmDialog({
  question,
  detail,
  confirmLabel,
  onConfirm,
  onCancel,
  children,
  confirmDisabled = false,
}: ConfirmDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (dialog.current?.open === false) dialog.current.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="confirm"
      aria-labelledby="confirm-question"
      aria-describedby="confirm-detail"
      onCancel={onCancel}
    >
      <h2 id="confirm-question">{question}</h2>
      <p id="confirm-detail">{detail}</p>
      {children}
      <div className="choices">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="danger" onClick={onConfirm} disabled={confirmDisabled}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
