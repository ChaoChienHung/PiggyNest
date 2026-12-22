import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, X } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useNotes } from '../context/notes-context';
import { NotesWorkspace } from './NotesWorkspace';
import { useDialogKeys } from './useDialogKeys';

/** Finance Notes over the current page. Closing is always safe: drafts live in NotesProvider. */
export const NotesDialog = () => {
    const { closeDialog } = useNotes();
    const { pathname, search } = useLocation();
    const panelRef = useRef<HTMLDivElement>(null);
    useDialogKeys(panelRef, closeDialog);

    useEffect(() => {
        const panel = panelRef.current;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        if (panel && !panel.contains(document.activeElement)) panel.focus();
        return () => { document.body.style.overflow = previousOverflow; };
    }, []);

    return createPortal(
        <div
            className="modal-backdrop notes-dialog-backdrop"
            role="presentation"
            onMouseDown={event => { if (event.target === event.currentTarget) closeDialog(); }}
        >
            <div
                ref={panelRef}
                className="glass-panel utility-modal notes-dialog animate-fade-in"
                role="dialog"
                aria-modal="true"
                aria-labelledby="notes-dialog-title"
                tabIndex={-1}
            >
                <div className="notes-dialog-head">
                    <h2 id="notes-dialog-title">Finance Notes</h2>
                    <Link
                        to="/notes"
                        state={{ from: `${pathname}${search}` }}
                        className="notes-dialog-control"
                        aria-label="Open full page"
                        title="Open full page"
                        onClick={closeDialog}
                    >
                        <Maximize2 size={20} aria-hidden="true" />
                    </Link>
                    <button type="button" className="notes-dialog-control" aria-label="Close notes" title="Close notes" onClick={closeDialog}>
                        <X size={24} aria-hidden="true" />
                    </button>
                </div>
                <NotesWorkspace inDialog />
            </div>
        </div>,
        document.body,
    );
};
