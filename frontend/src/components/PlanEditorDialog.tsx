import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ConfirmModal } from './ConfirmModal';
import { useDialogKeys } from './useDialogKeys';

interface PlanEditorDialogProps {
    title: string;
    /** Serialized form state; any difference from its first value counts as unsaved changes. */
    snapshot: string;
    busy: boolean;
    error: string;
    /** Id of the form in `children` that the footer button submits. */
    formId: string;
    submitLabel: string;
    submitDisabled: boolean;
    /** Stays visible above the footer buttons while the form scrolls. */
    summary: ReactNode;
    /** Narrow panel for short forms. */
    compact?: boolean;
    onClose: () => void;
    children: ReactNode;
}

/** Modal frame for the plan and goal editors. Closing with unsaved changes asks first. */
export const PlanEditorDialog = ({
    title, snapshot, busy, error, formId, submitLabel, submitDisabled, summary, compact = false, onClose, children,
}: PlanEditorDialogProps) => {
    const panelRef = useRef<HTMLDivElement>(null);
    const [initialSnapshot] = useState(snapshot);
    const [confirming, setConfirming] = useState(false);

    const requestClose = () => {
        if (busy) return;
        if (snapshot !== initialSnapshot) setConfirming(true);
        else onClose();
    };

    useEffect(() => {
        const opener = document.activeElement;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        panelRef.current?.focus();
        return () => {
            document.body.style.overflow = previousOverflow;
            if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
        };
    }, []);

    useDialogKeys(panelRef, requestClose);

    return createPortal(
        <>
            <div
                className="modal-backdrop"
                role="presentation"
                onMouseDown={event => { if (event.target === event.currentTarget) requestClose(); }}
            >
                <div
                    ref={panelRef}
                    className={`glass-panel utility-modal plan-editor-dialog${compact ? ' is-compact' : ''} animate-fade-in`}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="plan-editor-title"
                    tabIndex={-1}
                >
                    <div className="utility-modal-header">
                        <h2 id="plan-editor-title" className="text-xl font-bold">{title}</h2>
                        <button
                            type="button"
                            className="btn btn-secondary utility-icon-close"
                            aria-label="Close editor"
                            disabled={busy}
                            onClick={requestClose}
                        >
                            <X size={18} aria-hidden="true" />
                        </button>
                    </div>
                    <div className="utility-modal-body">{children}</div>
                    <div className="plan-editor-footer">
                        {summary}
                        {error && <p className="text-danger" role="alert">{error}</p>}
                        <button type="button" className="btn btn-secondary" disabled={busy} onClick={requestClose}>
                            Cancel
                        </button>
                        <button type="submit" form={formId} className="btn btn-primary" disabled={submitDisabled}>
                            {submitLabel}
                        </button>
                    </div>
                </div>
            </div>
            <ConfirmModal
                isOpen={confirming}
                title="Discard Changes"
                message="Your changes have not been saved."
                variant="warning"
                confirmText="Discard"
                cancelText="Keep Editing"
                onConfirm={onClose}
                onCancel={() => setConfirming(false)}
            />
        </>,
        document.body,
    );
};
