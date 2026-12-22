import { Link, useLocation } from 'react-router-dom';
import { Plus, Target } from 'lucide-react';
import { useNotes } from '../context/notes-context';
import { FloatingTools } from '../components/FloatingTools';
import { NotesWorkspace } from '../components/NotesWorkspace';

export const FinanceNotes = () => {
    const { startNewNote } = useNotes();
    const location = useLocation();
    const backTarget = (location.state as { from?: string } | null)?.from ?? '/';

    return (
        <main className="container page-layout-container with-floating-tools animate-fade-in notes-page">
            <header className="reports-header">
                <div>
                    <Link to={backTarget} className="text-accent-primary">← Back</Link>
                    <h1 className="dashboard-title">Finance Notes</h1>
                    <p className="text-text-secondary">
                        Keep saving principles, goal reminders, or monthly reflections close to your ledger.
                    </p>
                </div>
                <div className="planning-header-controls">
                    <button type="button" className="btn btn-primary" onClick={startNewNote}>
                        <Plus size={16} aria-hidden="true" /> New Note
                    </button>
                    <Link to="/planning" className="btn btn-secondary">
                        <Target size={16} aria-hidden="true" /> Financial Planning
                    </Link>
                </div>
            </header>

            <NotesWorkspace />

            <FloatingTools />
        </main>
    );
};
