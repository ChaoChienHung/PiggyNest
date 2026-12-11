import { useEffect, useRef, useState } from 'react';
import { BarChart3, FileText, NotebookPen, PiggyBank, Target } from 'lucide-react';
import { Link } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/useAuth';

interface FloatingToolsProps { bankId?: number }

export const FloatingTools = ({ bankId }: FloatingToolsProps) => {
    const { user } = useAuth();
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!open) return;
        const closeOutside = (event: PointerEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener('pointerdown', closeOutside);
        return () => document.removeEventListener('pointerdown', closeOutside);
    }, [open]);
    const suffix = bankId ? `?bank=${bankId}` : '';
    const backTarget = bankId ? `/piggybanks/${bankId}` : '/';
    return createPortal(<div ref={rootRef} className={`floating-tools${open ? ' is-open' : ''}`}
        onPointerEnter={event => { if (event.pointerType === 'mouse') setOpen(true); }}
        onPointerLeave={event => { if (event.pointerType === 'mouse') setOpen(false); }}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
        onKeyDown={event => { if (event.key === 'Escape') { setOpen(false); triggerRef.current?.focus(); } }}>
        <div className="floating-tools-actions" id="floating-tools-actions">
            {user?.monthly_planning_enabled && (
                <Link to="/planning" state={{ from: backTarget }}
                    className="floating-tools-action" aria-label="Monthly Planning" title="Monthly Planning" onClick={() => setOpen(false)}>
                    <Target size={23} aria-hidden="true" />
                </Link>
            )}
            {user?.finance_notes_enabled && (
                <Link to="/notes" state={{ from: backTarget }}
                    className="floating-tools-action" aria-label="Finance Notes" title="Finance Notes" onClick={() => setOpen(false)}>
                    <NotebookPen size={23} aria-hidden="true" />
                </Link>
            )}
            <Link to={`/analysis${suffix}`} state={{ from: backTarget }}
                className="floating-tools-action" aria-label="Graph Analysis" title="Graph Analysis" onClick={() => setOpen(false)}>
                <BarChart3 size={23} aria-hidden="true" />
            </Link>
            <Link to={`/reports${suffix}`} state={{ from: backTarget }}
                className="floating-tools-action" aria-label="Reports" title="Reports" onClick={() => setOpen(false)}>
                <FileText size={23} aria-hidden="true" />
            </Link>
        </div>
        <button ref={triggerRef} type="button" className="floating-tools-trigger"
            aria-label="Additional tools" aria-expanded={open} aria-controls="floating-tools-actions"
            onClick={() => setOpen(!open)}><PiggyBank size={41} strokeWidth={1.9} aria-hidden="true" /></button>
    </div>, document.body);
};
