import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { BarChart3, ClipboardList, FileText, House, Lock, Menu, Moon, NotebookPen, PiggyBank as Piggy, Settings, Sun, Target, X } from 'lucide-react';
import { pendingApi } from '../api/pending';
import { piggybanksApi } from '../api/piggybanks';
import { useNotes } from '../context/notes-context';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/useAuth';
import type { PiggyBank } from '../types';
import { LEDGER_CHANGED_EVENT, announceLedgerChange, requestAddEntry } from '../utils/ledgerEvents';
import { AddTransactionDialog } from './AddTransactionDialog';
import { SettingsDialog } from './SettingsDialog';
import { useDialogKeys } from './useDialogKeys';

const MoreSheet = ({ onClose, onSettings }: { onClose: () => void; onSettings: () => void }) => {
    const panelRef = useRef<HTMLDivElement>(null);
    const { pathname } = useLocation();
    const { openDialog } = useNotes();
    const { theme, toggleTheme } = useTheme();
    const { logout } = useAuth();
    useDialogKeys(panelRef, onClose);
    useEffect(() => { panelRef.current?.focus(); }, []);

    // Opened from a PiggyBank's page, the two reports start with that PiggyBank.
    const bankId = pathname.match(/^\/piggybanks\/(\d+)$/)?.[1];
    const suffix = bankId ? `?bank=${bankId}` : '';

    return createPortal(
        <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
            <div ref={panelRef} tabIndex={-1} className="glass-panel utility-modal more-sheet" role="dialog" aria-modal="true" aria-labelledby="more-sheet-title">
                <div className="utility-modal-header">
                    <h2 id="more-sheet-title" className="text-xl font-bold">More</h2>
                    <button type="button" className="btn btn-secondary utility-icon-close" onClick={onClose} aria-label="Close" title="Close">
                        <X size={18} aria-hidden="true" />
                    </button>
                </div>
                <div className="utility-modal-body more-sheet-list">
                    <Link to={`/analysis${suffix}`} onClick={onClose}><BarChart3 size={20} aria-hidden="true" /> Graph Analysis</Link>
                    <Link to={`/reports${suffix}`} onClick={onClose}><FileText size={20} aria-hidden="true" /> Reports</Link>
                    {pathname !== '/notes' && (
                        <button type="button" onClick={() => { onClose(); openDialog(); }}><NotebookPen size={20} aria-hidden="true" /> Finance Notes</button>
                    )}
                    <button type="button" onClick={onSettings}><Settings size={20} aria-hidden="true" /> Settings</button>
                    <button type="button" onClick={toggleTheme}>
                        {theme === 'dark' ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
                        {theme === 'dark' ? 'Light mode' : 'Dark mode'}
                    </button>
                    <button type="button" onClick={logout}><Lock size={20} aria-hidden="true" /> Lock</button>
                </div>
            </div>
        </div>,
        document.body,
    );
};

/** Bottom bar of the phone layout. It replaces the floating tools and most header buttons. */
export const MobileNav = ({ onLedgerChange }: { onLedgerChange: () => void }) => {
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const [pending, setPending] = useState(0);
    const [sheet, setSheet] = useState<'more' | 'settings' | null>(null);
    const [banks, setBanks] = useState<PiggyBank[] | null>(null);
    const addRef = useRef<HTMLButtonElement>(null);
    const moreRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        let active = true;
        const refresh = () => {
            pendingApi.list('pending').then(items => { if (active) setPending(items.length); })
                .catch(() => { /* the badge is optional */ });
        };
        refresh();
        window.addEventListener(LEDGER_CHANGED_EVENT, refresh);
        return () => {
            active = false;
            window.removeEventListener(LEDGER_CHANGED_EVENT, refresh);
        };
    }, [pathname]);

    const add = async () => {
        if (requestAddEntry()) return;
        try {
            const loaded = await piggybanksApi.list();
            if (loaded.length) setBanks(loaded);
            else navigate('/');
        } catch (err) {
            console.error('Could not load PiggyBanks', err);
        }
    };
    const closeAdd = () => {
        setBanks(null);
        addRef.current?.focus();
    };
    const closeMore = () => {
        setSheet(null);
        moreRef.current?.focus();
    };
    const tab = ({ isActive }: { isActive: boolean }) => `mobile-nav-item${isActive ? ' is-active' : ''}`;
    const inMore = ['/analysis', '/reports', '/notes'].includes(pathname);

    return <>
        {createPortal(
            <nav className="mobile-nav" aria-label="Main">
                <NavLink to="/" end className={tab}><House size={22} aria-hidden="true" />Home</NavLink>
                <NavLink to="/ledger-queue" className={tab} aria-label={`Queue (${pending} pending)`}>
                    <ClipboardList size={22} aria-hidden="true" />Queue
                    {pending > 0 && <span className="quick-tool-badge">{pending}</span>}
                </NavLink>
                <button ref={addRef} type="button" className="mobile-nav-add" onClick={add} aria-label="Add Transaction">
                    <span className="mobile-nav-coin" aria-hidden="true" />
                    <span className="mobile-nav-pig"><Piggy size={32} strokeWidth={1.9} aria-hidden="true" /></span>
                    Add
                </button>
                <NavLink to="/planning" className={tab}><Target size={22} aria-hidden="true" />Planning</NavLink>
                <button ref={moreRef} type="button" className={tab({ isActive: inMore })} aria-haspopup="dialog" onClick={() => setSheet('more')}>
                    <Menu size={22} aria-hidden="true" />More
                </button>
            </nav>,
            document.body,
        )}
        {sheet === 'more' && <MoreSheet onClose={closeMore} onSettings={() => setSheet('settings')} />}
        {sheet === 'settings' && <SettingsDialog onClose={closeMore} />}
        {banks && <AddTransactionDialog banks={banks} onClose={closeAdd} onSaved={() => {
            closeAdd();
            announceLedgerChange();
            onLedgerChange();
        }} />}
    </>;
};
