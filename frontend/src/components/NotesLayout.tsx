import { Suspense, lazy } from 'react';
import { Outlet } from 'react-router-dom';
import { NotesProvider } from '../context/NotesProvider';
import { useNotes } from '../context/notes-context';

const NotesDialog = lazy(() => import('./NotesDialog').then(m => ({ default: m.NotesDialog })));

const DialogSlot = () => {
    const { dialogOpen } = useNotes();
    return dialogOpen ? <Suspense fallback={null}><NotesDialog /></Suspense> : null;
};

/** Keeps the notes dialog and its drafts mounted while signed-in pages change. */
export const NotesLayout = () => (
    <NotesProvider>
        <Outlet />
        <DialogSlot />
    </NotesProvider>
);
