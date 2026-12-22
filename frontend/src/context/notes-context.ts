import { createContext, useContext } from 'react';
import type { FinanceNote } from '../types';

export type NoteId = number | 'new';

/** Unsaved editor state. The base values let a draft report changes without its note. */
export interface NoteDraft {
    title: string;
    content: string;
    pinned: boolean;
    baseTitle: string;
    baseContent: string;
}

export interface NoteStatus { id: NoteId; kind: 'success' | 'error'; text: string }

export interface NotesContextValue {
    notes: FinanceNote[];
    loaded: boolean;
    loadError: string;
    refresh: () => Promise<void>;
    /** The note shown in the editor, falling back to the first note. */
    activeId: NoteId | null;
    drafts: Partial<Record<NoteId, NoteDraft>>;
    saving: boolean;
    status: NoteStatus | null;
    selectNote: (id: NoteId) => void;
    startNewNote: () => void;
    startEditing: (note: FinanceNote) => void;
    updateDraft: (id: NoteId, changes: Partial<Pick<NoteDraft, 'title' | 'content' | 'pinned'>>) => void;
    discardDraft: (id: NoteId) => void;
    saveDraft: (id: NoteId) => Promise<void>;
    togglePin: (note: FinanceNote) => Promise<void>;
    removeNote: (note: FinanceNote) => Promise<void>;
    /** Phone dialog: whether a note is open instead of the list. */
    detailOpen: boolean;
    setDetailOpen: (open: boolean) => void;
    dialogOpen: boolean;
    openDialog: () => void;
    closeDialog: () => void;
}

export const NotesContext = createContext<NotesContextValue | null>(null);

export const isDraftDirty = (draft: NoteDraft | undefined): boolean =>
    draft !== undefined &&
    (draft.title !== draft.baseTitle || draft.content !== draft.baseContent || draft.pinned);

export const useNotes = (): NotesContextValue => {
    const value = useContext(NotesContext);
    if (!value) throw new Error('useNotes must be used within NotesProvider');
    return value;
};
