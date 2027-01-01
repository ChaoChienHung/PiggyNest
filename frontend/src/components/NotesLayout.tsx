import { Fragment, Suspense, lazy, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { NotesProvider } from '../context/NotesProvider';
import { useNotes } from '../context/notes-context';
import { MobileNav } from './MobileNav';
import { usePhoneLayout } from './usePhoneLayout';

const NotesDialog = lazy(() => import('./NotesDialog').then(m => ({ default: m.NotesDialog })));

const DialogSlot = () => {
    const { dialogOpen } = useNotes();
    return dialogOpen ? <Suspense fallback={null}><NotesDialog /></Suspense> : null;
};

/** Keeps the notes dialog, its drafts, and the phone's bottom bar mounted while signed-in pages change. */
export const NotesLayout = () => {
    const phone = usePhoneLayout();
    // An entry added from the bottom bar reloads a page that has no form of its own.
    const [pageKey, setPageKey] = useState(0);
    return (
        <NotesProvider>
            <Fragment key={pageKey}><Outlet /></Fragment>
            <DialogSlot />
            {phone && <MobileNav onLedgerChange={() => setPageKey(current => current + 1)} />}
        </NotesProvider>
    );
};
