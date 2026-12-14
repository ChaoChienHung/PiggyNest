import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { NotebookPen, Pencil, Pin, Plus, Save, Search, Target, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { getApiError } from '../api/client';
import { notesApi } from '../api/notes';
import type { FinanceNote } from '../types';
import { asDateFormat, formatDate } from '../utils/dates';
import { ConfirmModal } from '../components/ConfirmModal';
import { FloatingTools } from '../components/FloatingTools';
import { MarkdownView } from '../components/MarkdownView';
import { markdownPreview } from '../utils/markdown';

const sortNotes = (items: FinanceNote[]) =>
    [...items].sort((a, b) => {
        if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
        const aTime = a.updated_at || a.created_at || '';
        const bTime = b.updated_at || b.created_at || '';
        if (aTime !== bTime) return bTime.localeCompare(aTime);
        return b.id - a.id;
    });

export const FinanceNotes = () => {
    const { user } = useAuth();
    const dateFormat = asDateFormat(user?.date_format);

    const [notes, setNotes] = useState<FinanceNote[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [searchQuery, setSearchQuery] = useState('');

    const [selectedId, setSelectedId] = useState<number | 'new' | null>(null);
    const [draftTitle, setDraftTitle] = useState('');
    const [draftContent, setDraftContent] = useState('');
    const [draftPinned, setDraftPinned] = useState(false);
    const [editing, setEditing] = useState(false);

    const [saving, setSaving] = useState(false);
    const [saveMessage, setSaveMessage] = useState('');
    const [saveError, setSaveError] = useState('');
    const [deleteTarget, setDeleteTarget] = useState<FinanceNote | null>(null);

    const loadNoteIntoEditor = useCallback((note: FinanceNote) => {
        setSelectedId(note.id);
        setDraftTitle(note.title);
        setDraftContent(note.content);
        setDraftPinned(note.is_pinned);
        setEditing(false);
        setSaveError('');
        setSaveMessage('');
    }, []);

    const startNewNote = useCallback(() => {
        setSelectedId('new');
        setDraftTitle('');
        setDraftContent('');
        setDraftPinned(false);
        setEditing(true);
        setSaveError('');
        setSaveMessage('');
    }, []);

    useEffect(() => {
        let active = true;
        setLoading(true);
        setError('');
        notesApi.list()
            .then((loaded) => {
                if (!active) return;
                const ordered = sortNotes(loaded);
                setNotes(ordered);
                if (ordered.length > 0) {
                    loadNoteIntoEditor(ordered[0]);
                } else {
                    setSelectedId(null);
                }
            })
            .catch(err => {
                if (active) setError(getApiError(err, 'Could not load finance notes.'));
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => { active = false; };
    }, [loadNoteIntoEditor]);

    const selectedNote = useMemo(
        () => (typeof selectedId === 'number' ? notes.find(n => n.id === selectedId) ?? null : null),
        [notes, selectedId],
    );

    const isDirty = useMemo(() => {
        if (selectedId === 'new') {
            return draftTitle.trim().length > 0 || draftContent.length > 0 || draftPinned;
        }
        if (!selectedNote) return false;
        return (
            draftTitle !== selectedNote.title ||
            draftContent !== selectedNote.content ||
            draftPinned !== selectedNote.is_pinned
        );
    }, [selectedId, selectedNote, draftTitle, draftContent, draftPinned]);

    const filteredNotes = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return notes;
        return notes.filter(
            note =>
                note.title.toLowerCase().includes(q) ||
                note.content.toLowerCase().includes(q),
        );
    }, [notes, searchQuery]);

    const pinnedNotes = useMemo(() => filteredNotes.filter(n => n.is_pinned), [filteredNotes]);
    const regularNotes = useMemo(() => filteredNotes.filter(n => !n.is_pinned), [filteredNotes]);

    const handleCancelEdit = () => {
        if (selectedNote) {
            loadNoteIntoEditor(selectedNote);
        } else if (notes.length > 0) {
            loadNoteIntoEditor(notes[0]);
        } else {
            setSelectedId(null);
            setEditing(false);
        }
    };

    const handleSave = useCallback(async () => {
        const trimmedTitle = draftTitle.trim();
        if (!trimmedTitle) {
            setSaveError('Please enter a note title.');
            return;
        }
        setSaving(true);
        setSaveError('');
        setSaveMessage('');
        try {
            if (selectedId === 'new' || selectedId === null) {
                const created = await notesApi.create({
                    title: trimmedTitle,
                    content: draftContent,
                    is_pinned: draftPinned,
                });
                setNotes(current => sortNotes([created, ...current]));
                loadNoteIntoEditor(created);
                setSaveMessage('Note created.');
            } else {
                const updated = await notesApi.update(selectedId, {
                    title: trimmedTitle,
                    content: draftContent,
                    is_pinned: draftPinned,
                });
                setNotes(current => sortNotes(current.map(item => (item.id === updated.id ? updated : item))));
                loadNoteIntoEditor(updated);
                setSaveMessage('Note saved.');
            }
        } catch (err) {
            setSaveError(getApiError(err, 'Could not save note.'));
        } finally {
            setSaving(false);
        }
    }, [draftTitle, draftContent, draftPinned, selectedId, loadNoteIntoEditor]);

    useEffect(() => {
        if (!editing || selectedId === null) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
                event.preventDefault();
                if (!saving) void handleSave();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [editing, selectedId, saving, handleSave]);

    const handleTogglePin = async () => {
        const nextPinned = !draftPinned;
        setDraftPinned(nextPinned);
        if (typeof selectedId === 'number' && selectedNote) {
            setSaving(true);
            setSaveError('');
            try {
                const updated = await notesApi.update(selectedId, { is_pinned: nextPinned });
                setNotes(current => sortNotes(current.map(item => (item.id === updated.id ? updated : item))));
                setDraftPinned(updated.is_pinned);
                setSaveMessage(updated.is_pinned ? 'Note pinned.' : 'Note unpinned.');
            } catch (err) {
                setDraftPinned(!nextPinned);
                setSaveError(getApiError(err, 'Could not update pin state.'));
            } finally {
                setSaving(false);
            }
        }
    };

    const handleConfirmDelete = async () => {
        if (!deleteTarget) return;
        const targetId = deleteTarget.id;
        setDeleteTarget(null);
        try {
            await notesApi.remove(targetId);
            const remaining = notes.filter(item => item.id !== targetId);
            setNotes(remaining);
            if (selectedId === targetId) {
                if (remaining.length > 0) {
                    loadNoteIntoEditor(remaining[0]);
                } else {
                    setSelectedId(null);
                    setDraftTitle('');
                    setDraftContent('');
                    setDraftPinned(false);
                }
            }
        } catch (err) {
            setSaveError(getApiError(err, 'Could not delete note.'));
        }
    };

    const renderNoteRow = (note: FinanceNote) => {
        const isActive = selectedId === note.id;
        const preview = markdownPreview(note.content) || 'No additional text';
        const stamp = note.updated_at || note.created_at;
        return (
            <button
                key={note.id}
                type="button"
                className={`notes-list-item${isActive ? ' is-active' : ''}`}
                onClick={() => loadNoteIntoEditor(note)}
            >
                <div className="notes-list-item-head">
                    <span className="notes-list-item-title">{note.title}</span>
                    {note.is_pinned && <Pin size={14} className="text-accent-primary" fill="currentColor" aria-hidden="true" />}
                </div>
                <p className="notes-list-item-preview">{preview}</p>
                {stamp && (
                    <span className="notes-list-item-date">
                        {formatDate(stamp, dateFormat)}
                    </span>
                )}
            </button>
        );
    };

    return (
        <main className="container page-layout-container with-floating-tools animate-fade-in notes-page">
            <header className="reports-header">
                <div>
                    <Link to="/" className="text-accent-primary">← Back</Link>
                    <h1 className="dashboard-title">Finance Notes</h1>
                    <p className="text-text-secondary">
                        Keep saving principles, goal reminders, or monthly reflections close to your ledger.
                    </p>
                </div>
                <div className="planning-header-controls">
                    <button type="button" className="btn btn-primary" onClick={startNewNote}>
                        <Plus size={16} aria-hidden="true" /> New Note
                    </button>
                    {user?.monthly_planning_enabled && (
                        <Link to="/planning" className="btn btn-secondary">
                            <Target size={16} aria-hidden="true" /> Monthly Planning
                        </Link>
                    )}
                </div>
            </header>

            {loading ? (
                <p className="text-muted">Loading finance notes…</p>
            ) : error ? (
                <p className="text-danger" role="alert">{error}</p>
            ) : (
                <div className="notes-layout">
                    <aside className="glass-panel notes-sidebar" aria-label="Notes list">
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
                        {selectedId === null ? (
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
                                    void handleSave();
                                }}
                            >
                                <div className="notes-editor-toolbar">
                                    {editing ? (
                                        <input
                                            type="text"
                                            maxLength={200}
                                            className="input-field notes-title-input"
                                            placeholder="Note title (e.g. 2026-12 Monthly Review)"
                                            value={draftTitle}
                                            onChange={(e) => setDraftTitle(e.target.value)}
                                            aria-label="Note title"
                                            required
                                        />
                                    ) : (
                                        <h2 className="notes-view-title">{draftTitle}</h2>
                                    )}
                                    <div className="notes-editor-actions">
                                        <button
                                            type="button"
                                            className={`btn btn-secondary${draftPinned ? ' is-pinned-btn' : ''}`}
                                            onClick={handleTogglePin}
                                            aria-label={draftPinned ? 'Unpin note' : 'Pin note'}
                                            aria-pressed={draftPinned}
                                            title={draftPinned ? 'Unpin note' : 'Pin note'}
                                        >
                                            <Pin size={16} fill={draftPinned ? 'currentColor' : 'none'} aria-hidden="true" />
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
                                        {editing ? (
                                            <>
                                                <button
                                                    type="button"
                                                    className="btn btn-secondary"
                                                    onClick={handleCancelEdit}
                                                    disabled={saving}
                                                    aria-label="Cancel editing"
                                                    title="Cancel editing"
                                                >
                                                    <X size={16} aria-hidden="true" />
                                                </button>
                                                <button
                                                    type="submit"
                                                    className="btn btn-primary"
                                                    disabled={saving || !isDirty}
                                                >
                                                    <Save size={16} aria-hidden="true" /> {saving ? 'Saving...' : 'Save'}
                                                </button>
                                            </>
                                        ) : (
                                            <button
                                                type="button"
                                                className="btn btn-primary"
                                                onClick={() => {
                                                    setSaveMessage('');
                                                    setEditing(true);
                                                }}
                                            >
                                                <Pencil size={16} aria-hidden="true" /> Edit
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {saveMessage && <p className="text-sm text-success" role="status">{saveMessage}</p>}
                                {saveError && <p className="text-sm text-danger" role="alert">{saveError}</p>}

                                {editing ? (
                                    <textarea
                                        className="input-field notes-content-textarea"
                                        placeholder={'Write in Markdown, e.g.\n## Monthly split\n1. Savings: **30%**\n- [ ] Review subscriptions'}
                                        value={draftContent}
                                        onChange={(e) => setDraftContent(e.target.value)}
                                        aria-label="Note content (Markdown)"
                                        autoFocus={selectedId !== 'new'}
                                    />
                                ) : draftContent.trim() ? (
                                    <MarkdownView source={draftContent} className="notes-markdown-view" />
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
                                    {editing && (
                                        <span className="text-xs text-muted">Markdown &amp; LaTeX supported · Ctrl/Cmd + S to save</span>
                                    )}
                                </div>
                            </form>
                        )}
                    </section>
                </div>
            )}

            <ConfirmModal
                isOpen={deleteTarget !== null}
                title="Delete Note"
                message={deleteTarget ? `Delete "${deleteTarget.title}" permanently?` : ''}
                variant="danger"
                confirmText="Delete"
                onConfirm={handleConfirmDelete}
                onCancel={() => setDeleteTarget(null)}
            />

            <FloatingTools />
        </main>
    );
};
