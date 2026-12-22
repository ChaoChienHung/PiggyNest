import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { getApiError } from '../api/client';
import { notesApi } from '../api/notes';
import type { FinanceNote } from '../types';
import { NotesContext, isDraftDirty, type NoteDraft, type NoteId, type NoteStatus } from './notes-context';

const sortNotes = (items: FinanceNote[]) =>
    [...items].sort((a, b) => {
        if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
        const aTime = a.updated_at || a.created_at || '';
        const bTime = b.updated_at || b.created_at || '';
        if (aTime !== bTime) return bTime.localeCompare(aTime);
        return b.id - a.id;
    });

type Drafts = Partial<Record<NoteId, NoteDraft>>;

const withoutDraft = (drafts: Drafts, id: NoteId): Drafts => {
    const next = { ...drafts };
    delete next[id];
    return next;
};

/**
 * Notes state shared by the notes dialog and the full page. It lives above the routes,
 * so unsaved drafts survive closing the dialog, changing pages, and switching notes.
 * Mounted inside ProtectedRoute: signing out unmounts it and clears the drafts.
 */
export const NotesProvider = ({ children }: { children: ReactNode }) => {
    const { pathname } = useLocation();
    const [notes, setNotes] = useState<FinanceNote[]>([]);
    const [loaded, setLoaded] = useState(false);
    const [loadError, setLoadError] = useState('');
    const [selectedId, setSelectedId] = useState<NoteId | null>(null);
    const [drafts, setDrafts] = useState<Drafts>({});
    const [saving, setSaving] = useState(false);
    const [status, setStatus] = useState<NoteStatus | null>(null);
    const [detailOpen, setDetailOpen] = useState(false);
    const [dialogPath, setDialogPath] = useState<string | null>(null);

    const selectionExists = selectedId === 'new'
        ? drafts.new !== undefined
        : notes.some(note => note.id === selectedId);
    const activeId = selectionExists ? selectedId : notes[0]?.id ?? null;

    const hasUnsavedDraft = Object.values(drafts).some(isDraftDirty);
    useEffect(() => {
        if (!hasUnsavedDraft) return;
        const warn = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [hasUnsavedDraft]);

    const refresh = useCallback(async () => {
        try {
            setNotes(sortNotes(await notesApi.list()));
            setLoaded(true);
            setLoadError('');
        } catch (err) {
            setLoadError(getApiError(err, 'Could not load finance notes.'));
        }
    }, []);

    const selectNote = (id: NoteId) => {
        if (activeId !== null && activeId !== id && !isDraftDirty(drafts[activeId])) {
            setDrafts(current => withoutDraft(current, activeId));
        }
        setSelectedId(id);
        setDetailOpen(true);
        setStatus(null);
    };

    const startNewNote = () => {
        selectNote('new');
        // Resume an unfinished new note instead of overwriting it.
        setDrafts(current => current.new ? current : {
            ...current,
            new: { title: '', content: '', pinned: false, baseTitle: '', baseContent: '' },
        });
    };

    const startEditing = (note: FinanceNote) => {
        setSelectedId(note.id);
        setStatus(null);
        setDrafts(current => ({
            ...current,
            [note.id]: {
                title: note.title, content: note.content, pinned: false,
                baseTitle: note.title, baseContent: note.content,
            },
        }));
    };

    const updateDraft = (id: NoteId, changes: Partial<NoteDraft>) => {
        setDrafts(current => {
            const draft = current[id];
            return draft ? { ...current, [id]: { ...draft, ...changes } } : current;
        });
    };

    const discardDraft = (id: NoteId) => {
        setDrafts(current => withoutDraft(current, id));
        setStatus(null);
        if (id === 'new') setDetailOpen(false);
    };

    const saveDraft = async (id: NoteId) => {
        const draft = drafts[id];
        if (!draft || saving) return;
        const title = draft.title.trim();
        if (!title) {
            setStatus({ id, kind: 'error', text: 'Please enter a note title.' });
            return;
        }
        setSaving(true);
        setStatus(null);
        try {
            if (id === 'new') {
                const created = await notesApi.create({ title, content: draft.content, is_pinned: draft.pinned });
                setNotes(current => sortNotes([created, ...current.filter(note => note.id !== created.id)]));
                setSelectedId(current => (current === 'new' ? created.id : current));
                setStatus({ id: created.id, kind: 'success', text: 'Note created.' });
            } else {
                const updated = await notesApi.update(id, { title, content: draft.content });
                setNotes(current => sortNotes(current.map(note => (note.id === id ? updated : note))));
                setStatus({ id, kind: 'success', text: 'Note saved.' });
            }
            setDrafts(current => withoutDraft(current, id));
        } catch (err) {
            setStatus({ id, kind: 'error', text: getApiError(err, 'Could not save note.') });
        } finally {
            setSaving(false);
        }
    };

    const togglePin = async (note: FinanceNote) => {
        setSaving(true);
        // Select it explicitly so the same note stays open when pinning reorders the list.
        setSelectedId(note.id);
        try {
            const updated = await notesApi.update(note.id, { is_pinned: !note.is_pinned });
            setNotes(current => sortNotes(current.map(item => (item.id === updated.id ? updated : item))));
            setStatus({ id: note.id, kind: 'success', text: updated.is_pinned ? 'Note pinned.' : 'Note unpinned.' });
        } catch (err) {
            setStatus({ id: note.id, kind: 'error', text: getApiError(err, 'Could not update pin state.') });
        } finally {
            setSaving(false);
        }
    };

    const removeNote = async (note: FinanceNote) => {
        try {
            await notesApi.remove(note.id);
            setNotes(current => current.filter(item => item.id !== note.id));
            setDrafts(current => withoutDraft(current, note.id));
            setDetailOpen(false);
        } catch (err) {
            setStatus({ id: note.id, kind: 'error', text: getApiError(err, 'Could not delete note.') });
        }
    };

    return (
        <NotesContext.Provider value={{
            notes, loaded, loadError, refresh, activeId, drafts, saving, status,
            selectNote, startNewNote, startEditing, updateDraft, discardDraft, saveDraft, togglePin, removeNote,
            detailOpen, setDetailOpen,
            // Tied to its page, so browser navigation does not carry the dialog along.
            dialogOpen: dialogPath === pathname,
            openDialog: () => setDialogPath(pathname),
            closeDialog: () => setDialogPath(null),
        }}>
            {children}
        </NotesContext.Provider>
    );
};
