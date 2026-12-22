import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { NotebookPen, Pencil, Pin, Plus, Save, Search, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { isDraftDirty, useNotes } from '../context/notes-context';
import type { FinanceNote } from '../types';
import { asDateFormat, formatDate } from '../utils/dates';
import { ConfirmModal } from './ConfirmModal';
import { MarkdownView } from './MarkdownView';
import { markdownPreview } from '../utils/markdown';

interface NotesWorkspaceProps {
    /** Dialog layout: columns scroll separately; phones show the list or the open note, one at a time. */
    inDialog?: boolean;
}

/** Notes list and editor, shared by the Finance Notes page and the notes dialog. */
export const NotesWorkspace = ({ inDialog = false }: NotesWorkspaceProps) => {
    const { user } = useAuth();
    const dateFormat = asDateFormat(user?.date_format);
    const {
        notes, loaded, loadError, refresh, activeId, drafts, saving, status,
        selectNote, startNewNote, startEditing, updateDraft, discardDraft, saveDraft, togglePin, removeNote,
        detailOpen, setDetailOpen,
    } = useNotes();
    const [searchQuery, setSearchQuery] = useState('');
    const [deleteTarget, setDeleteTarget] = useState<FinanceNote | null>(null);

    useEffect(() => { void refresh(); }, [refresh]);

    const draft = activeId === null ? undefined : drafts[activeId];
    const selectedNote = notes.find(note => note.id === activeId) ?? null;
    const pinned = selectedNote ? selectedNote.is_pinned : draft?.pinned ?? false;

    const filteredNotes = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return notes;
        return notes.filter(
            note =>
                note.title.toLowerCase().includes(q) ||
                note.content.toLowerCase().includes(q),
        );
    }, [notes, searchQuery]);
    const pinnedNotes = filteredNotes.filter(n => n.is_pinned);
    const regularNotes = filteredNotes.filter(n => !n.is_pinned);

    const handleTogglePin = () => {
        if (selectedNote) void togglePin(selectedNote);
        else updateDraft('new', { pinned: !pinned });
    };

    const handleConfirmDelete = () => {
        if (deleteTarget) void removeNote(deleteTarget);
        setDeleteTarget(null);
    };

    const renderNoteRow = (note: FinanceNote) => {
        const isActive = activeId === note.id;
        const preview = markdownPreview(note.content) || 'No additional text';
        const stamp = note.updated_at || note.created_at;
        return (
            <button
                key={note.id}
                type="button"
                className={`notes-list-item${isActive ? ' is-active' : ''}`}
                onClick={() => selectNote(note.id)}
            >
                <div className="notes-list-item-head">
                    <span className="notes-list-item-title">{note.title}</span>
                    {note.is_pinned && <Pin size={14} className="text-accent-primary" fill="currentColor" aria-hidden="true" />}
                </div>
                <p className="notes-list-item-preview">{preview}</p>
                {isDraftDirty(drafts[note.id]) ? (
                    <span className="notes-list-item-unsaved">Unsaved changes</span>
                ) : stamp && (
                    <span className="notes-list-item-date">
                        {formatDate(stamp, dateFormat)}
                    </span>
                )}
            </button>
        );
    };

    if (!loaded) {
        return loadError
            ? <p className="text-danger" role="alert">{loadError}</p>
            : <p className="text-muted">Loading finance notes…</p>;
    }

    return (
        <>
            {loadError && <p className="text-danger" role="alert">{loadError}</p>}
            <div className={`notes-layout${inDialog ? ' is-dialog' : ''}${inDialog && detailOpen ? ' is-detail' : ''}`}>
                <aside className="glass-panel notes-sidebar" aria-label="Notes list">
                    <div className="notes-list-tools">
                        <div className="notes-search-wrap">
                            <Search size={16} className="notes-search-icon" aria-hidden="true" />
                            <input
                                type="search"
                                className="input-field notes-search-input"
                                placeholder="Search notes..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                aria-label="Search finance notes"
                            />
                        </div>
                        {inDialog && (
                            <button type="button" className="notes-new-button" onClick={startNewNote} aria-label="New note" title="New note">
                                <Plus size={20} aria-hidden="true" />
                            </button>
                        )}
                    </div>

                    {drafts.new && (
                        <button
                            type="button"
                            className={`notes-list-item${activeId === 'new' ? ' is-active' : ''}`}
                            onClick={() => selectNote('new')}
                        >
                            <span className="notes-list-item-title">{drafts.new.title.trim() || 'New note'}</span>
                            <span className="notes-list-item-unsaved">Unsaved draft</span>
                        </button>
                    )}

                    {filteredNotes.length === 0 ? (
                        <p className="text-sm text-muted p-3">
                            {notes.length === 0 ? 'No notes yet. Create your first note.' : 'No matching notes.'}
                        </p>
                    ) : (
                        <div className="notes-list-scroll">
                            {pinnedNotes.length > 0 && (
                                <div className="notes-group">
                                    <span className="notes-group-label">Pinned</span>
                                    {pinnedNotes.map(renderNoteRow)}
                                </div>
                            )}
                            {regularNotes.length > 0 && (
                                <div className="notes-group">
                                    <span className="notes-group-label">Notes</span>
                                    {regularNotes.map(renderNoteRow)}
                                </div>
                            )}
                        </div>
                    )}
                </aside>

                <section className="glass-panel notes-editor" aria-label="Note editor">
                    {inDialog && (
                        <button type="button" className="notes-back-button" onClick={() => setDetailOpen(false)}>
                            ← All notes
                        </button>
                    )}
                    {activeId === null ? (
                        <div className="notes-empty-editor">
                            <NotebookPen size={36} className="text-accent-primary mb-3" aria-hidden="true" />
                            <h2 className="text-xl font-bold mb-2">Write your first finance note</h2>
                            <p className="text-text-secondary mb-6">
                                Jot down your savings rules, target milestones, or a quick monthly review.
                            </p>
                            <button type="button" className="btn btn-primary" onClick={startNewNote}>
                                <Plus size={16} aria-hidden="true" /> Create First Note
                            </button>
                        </div>
                    ) : (
                        <form
                            className="notes-editor-form"
                            onSubmit={(e) => {
                                e.preventDefault();
                                void saveDraft(activeId);
                            }}
                            onKeyDown={(e) => {
                                if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                                    e.preventDefault();
                                    if (draft) void saveDraft(activeId);
                                }
                            }}
                        >
                            <div className="notes-editor-toolbar">
                                {draft ? (
                                    <input
                                        type="text"
                                        maxLength={200}
                                        className="input-field notes-title-input"
                                        placeholder="Note title (e.g. 2026-12 Monthly Review)"
                                        value={draft.title}
                                        readOnly={saving}
                                        onChange={(e) => updateDraft(activeId, { title: e.target.value })}
                                        aria-label="Note title"
                                        required
                                    />
                                ) : (
                                    <h2 className="notes-view-title">{selectedNote?.title}</h2>
                                )}
                                <div className="notes-editor-actions">
                                    <button
                                        type="button"
                                        className={`btn btn-secondary${pinned ? ' is-pinned-btn' : ''}`}
                                        onClick={handleTogglePin}
                                        disabled={saving}
                                        aria-label={pinned ? 'Unpin note' : 'Pin note'}
                                        aria-pressed={pinned}
                                        title={pinned ? 'Unpin note' : 'Pin note'}
                                    >
                                        <Pin size={16} fill={pinned ? 'currentColor' : 'none'} aria-hidden="true" />
                                    </button>
                                    {selectedNote && (
                                        <button
                                            type="button"
                                            className="btn btn-secondary"
                                            onClick={() => setDeleteTarget(selectedNote)}
                                            aria-label="Delete note"
                                            title="Delete note"
                                        >
                                            <Trash2 size={16} aria-hidden="true" />
                                        </button>
                                    )}
                                    {draft ? (
                                        <>
                                            <button
                                                type="button"
                                                className="btn btn-secondary"
                                                onClick={() => discardDraft(activeId)}
                                                disabled={saving}
                                                aria-label="Cancel editing"
                                                title="Cancel editing"
                                            >
                                                <X size={16} aria-hidden="true" />
                                            </button>
                                            <button
                                                type="submit"
                                                className="btn btn-primary"
                                                disabled={saving || !isDraftDirty(draft)}
                                            >
                                                <Save size={16} aria-hidden="true" /> {saving ? 'Saving...' : 'Save'}
                                            </button>
                                        </>
                                    ) : (
                                        <button
                                            type="button"
                                            className="btn btn-primary"
                                            onClick={() => { if (selectedNote) startEditing(selectedNote); }}
                                        >
                                            <Pencil size={16} aria-hidden="true" /> Edit
                                        </button>
                                    )}
                                </div>
                            </div>

                            {status?.id === activeId && (
                                <p
                                    className={`text-sm ${status.kind === 'error' ? 'text-danger' : 'text-success'}`}
                                    role={status.kind === 'error' ? 'alert' : 'status'}
                                >
                                    {status.text}
                                </p>
                            )}

                            {draft ? (
                                <textarea
                                    className="input-field notes-content-textarea"
                                    placeholder={'Write in Markdown, e.g.\n## Monthly split\n1. Savings: **30%**\n- [ ] Review subscriptions'}
                                    value={draft.content}
                                    readOnly={saving}
                                    onChange={(e) => updateDraft(activeId, { content: e.target.value })}
                                    aria-label="Note content (Markdown)"
                                    autoFocus={activeId !== 'new'}
                                />
                            ) : selectedNote?.content.trim() ? (
                                <MarkdownView source={selectedNote.content} className="notes-markdown-view" />
                            ) : (
                                <p className="notes-markdown-view notes-markdown-empty text-muted">
                                    This note is empty. Select Edit to add content.
                                </p>
                            )}

                            <div className="notes-editor-footer">
                                <span className="text-xs text-muted">
                                    {selectedNote?.updated_at
                                        ? `Updated ${formatDate(selectedNote.updated_at, dateFormat)}`
                                        : 'Unsaved draft'}
                                </span>
                                {draft && (
                                    <span className="text-xs text-muted">Markdown &amp; LaTeX supported · Ctrl/Cmd + S to save</span>
                                )}
                            </div>
                        </form>
                    )}
                </section>
            </div>
            {createPortal(
                <ConfirmModal
                    isOpen={deleteTarget !== null}
                    title="Delete Note"
                    message={deleteTarget ? `Delete "${deleteTarget.title}" permanently?` : ''}
                    variant="danger"
                    confirmText="Delete"
                    onConfirm={handleConfirmDelete}
                    onCancel={() => setDeleteTarget(null)}
                />,
                document.body,
            )}
        </>
    );
};
