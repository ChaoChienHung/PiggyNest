import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { BarChart3, ClipboardList, FileText, House, Lock, Menu, Moon, NotebookPen, PiggyBank as Piggy, Settings, Sun, Target } from 'lucide-react';
import { pendingApi } from '../api/pending';
import { piggybanksApi } from '../api/piggybanks';
import { useNotes } from '../context/notes-context';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/useAuth';
import type { PiggyBank } from '../types';
import { LEDGER_CHANGED_EVENT, announceLedgerChange, requestAddEntry } from '../utils/ledgerEvents';
import { AddTransactionDialog } from './AddTransactionDialog';
import { SettingsDialog } from './SettingsDialog';
import { NotificationBell } from './NotificationBell';

/** Opened from a PiggyBank's page, Graph Analysis and Reports start with that PiggyBank. */
const useBankSuffix = () => {
    const bankId = useLocation().pathname.match(/^\/piggybanks\/(\d+)$/)?.[1];
    return bankId ? `?bank=${bankId}` : '';
};

interface SideNavProps {
    pending: number;
    addRef: RefObject<HTMLButtonElement | null>;
    settingsRef: RefObject<HTMLButtonElement | null>;
    onAdd: () => void;
    onSettings: () => void;
}

/** Side menu of wider screens; it shrinks to icons when the window is narrow. */
const SideNav = ({ pending, addRef, settingsRef, onAdd, onSettings }: SideNavProps) => {
    const { openDialog } = useNotes();
    const { theme, toggleTheme } = useTheme();
    const { logout } = useAuth();
    const suffix = useBankSuffix();
    const themeLabel = theme === 'dark' ? 'Light mode' : 'Dark mode';
    const item = ({ isActive }: { isActive: boolean }) => `side-nav-item${isActive ? ' is-active' : ''}`;
    return (
        <nav className="side-nav" aria-label="Main">
            <Link to="/" className="side-nav-brand" title="PiggyNest">
                <img src="/piggynest.svg" alt="" width={34} height={34} /><span className="side-nav-label">PiggyNest</span>
            </Link>
            <button ref={addRef} type="button" className="nav-add side-nav-add" onClick={onAdd} title="Add Transaction" aria-label="Add Transaction">
                <span className="nav-pig"><span className="nav-coin" aria-hidden="true" /><Piggy size={28} strokeWidth={1.9} aria-hidden="true" /></span>
                <span className="side-nav-label">Add Transaction</span>
            </button>
            <div className="side-nav-group">
                <NavLink to="/" end className={item} title="Dashboard"><House size={20} aria-hidden="true" /><span className="side-nav-label">Dashboard</span></NavLink>
                <NavLink to="/ledger-queue" className={item} title="Ledger Queue" aria-label={`Ledger Queue (${pending} pending)`}>
                    <ClipboardList size={20} aria-hidden="true" /><span className="side-nav-label">Ledger Queue</span>
                    {pending > 0 && <span className="quick-tool-badge">{pending}</span>}
                </NavLink>
                <NavLink to="/planning" className={item} title="Financial Planning"><Target size={20} aria-hidden="true" /><span className="side-nav-label">Financial Planning</span></NavLink>
            </div>
            <div className="side-nav-group">
                <NavLink to={`/analysis${suffix}`} className={item} title="Graph Analysis"><BarChart3 size={20} aria-hidden="true" /><span className="side-nav-label">Graph Analysis</span></NavLink>
                <NavLink to={`/reports${suffix}`} className={item} title="Reports"><FileText size={20} aria-hidden="true" /><span className="side-nav-label">Reports</span></NavLink>
                <button type="button" className="side-nav-item" title="Finance Notes" onClick={openDialog}><NotebookPen size={20} aria-hidden="true" /><span className="side-nav-label">Finance Notes</span></button>
            </div>
            <div className="side-nav-group side-nav-foot">
                <NotificationBell className="side-nav-item" labelled />
                <button ref={settingsRef} type="button" className="side-nav-item" title="Settings" onClick={onSettings}><Settings size={20} aria-hidden="true" /><span className="side-nav-label">Settings</span></button>
                <button type="button" className="side-nav-item" title={themeLabel} onClick={toggleTheme}>
                    {theme === 'dark' ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}<span className="side-nav-label">{themeLabel}</span>
                </button>
                <button type="button" className="side-nav-item" title="Lock" onClick={logout}><Lock size={20} aria-hidden="true" /><span className="side-nav-label">Lock</span></button>
            </div>
        </nav>
    );
};

/** The app's menu: a bottom bar on phones, a side menu on wider screens. */
export const AppNav = ({ phone, onLedgerChange }: { phone: boolean; onLedgerChange: () => void }) => {
    const { pathname, state } = useLocation();
    const bankSuffix = useBankSuffix();
    const navigate = useNavigate();
    const [pending, setPending] = useState(0);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [banks, setBanks] = useState<PiggyBank[] | null>(null);
    const addRef = useRef<HTMLButtonElement>(null);
    const settingsRef = useRef<HTMLButtonElement>(null);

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
    const closeSettings = () => {
        setSettingsOpen(false);
        settingsRef.current?.focus();
    };
    const tab = ({ isActive }: { isActive: boolean }) => `mobile-nav-item${isActive ? ' is-active' : ''}`;
    const inMore = ['/analysis', '/reports', '/notes'].includes(pathname);

    return <>
        {!phone && <SideNav pending={pending} addRef={addRef} settingsRef={settingsRef} onAdd={add} onSettings={() => setSettingsOpen(true)} />}
        {phone && createPortal(
            <nav className="mobile-nav" aria-label="Main">
                <NavLink to="/" end className={tab}><House size={22} aria-hidden="true" />Home</NavLink>
                <NavLink to="/ledger-queue" className={tab} aria-label={`Queue (${pending} pending)`}>
                    <ClipboardList size={22} aria-hidden="true" />Queue
                    {pending > 0 && <span className="quick-tool-badge">{pending}</span>}
                </NavLink>
                <button ref={addRef} type="button" className="nav-add mobile-nav-add" onClick={add} aria-label="Add Transaction">
                    <span className="nav-pig"><span className="nav-coin" aria-hidden="true" /><Piggy size={32} strokeWidth={1.9} aria-hidden="true" /></span>
                    Add
                </button>
                <NavLink to="/planning" className={tab}><Target size={22} aria-hidden="true" />Planning</NavLink>
                <NavLink to="/more" state={pathname === '/more' ? state : { bankSuffix }} className={({ isActive }) => tab({ isActive: isActive || inMore })}>
                    <Menu size={22} aria-hidden="true" />More
                </NavLink>
            </nav>,
            document.body,
        )}
        {settingsOpen && <SettingsDialog onClose={closeSettings} />}
        {banks && <AddTransactionDialog banks={banks} onClose={closeAdd} onSaved={() => {
            closeAdd();
            announceLedgerChange();
            onLedgerChange();
        }} />}
    </>;
};
