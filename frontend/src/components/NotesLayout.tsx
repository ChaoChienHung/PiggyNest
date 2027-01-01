import { Fragment, Suspense, lazy, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { NotesProvider } from '../context/NotesProvider';
import { useNotes } from '../context/notes-context';
import { AppNav } from './AppNav';
import { usePhoneLayout } from './usePhoneLayout';

const NotesDialog = lazy(() => import('./NotesDialog').then(m => ({ default: m.NotesDialog })));

const DialogSlot = () => {
    const { dialogOpen } = useNotes();
    return dialogOpen ? <Suspense fallback={null}><NotesDialog /></Suspense> : null;
};

/** Keeps the notes dialog, its drafts, and the menu mounted while signed-in pages change. */
export const NotesLayout = () => {
    const phone = usePhoneLayout();
    // An entry added from the menu reloads a page that has no form of its own.
    const [pageKey, setPageKey] = useState(0);
    return (
        <NotesProvider>
            <AppNav phone={phone} onLedgerChange={() => setPageKey(current => current + 1)} />
            <div className="app-content"><Fragment key={pageKey}><Outlet /></Fragment></div>
            <DialogSlot />
        </NotesProvider>
    );
};
