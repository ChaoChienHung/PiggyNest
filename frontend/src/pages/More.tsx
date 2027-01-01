import { useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { BarChart3, ChevronRight, FileText, Lock, Moon, NotebookPen, Settings, Sun } from 'lucide-react';
import { SettingsDialog } from '../components/SettingsDialog';
import { usePhoneLayout } from '../components/usePhoneLayout';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/useAuth';

/** What the phone's bottom bar does not hold. Wider screens have all of it in the side menu. */
export const More = () => {
    const phone = usePhoneLayout();
    const { theme, toggleTheme } = useTheme();
    const { logout } = useAuth();
    const [settingsOpen, setSettingsOpen] = useState(false);
    const settingsRef = useRef<HTMLButtonElement>(null);
    // Opened from a PiggyBank's page, the two reports start with that PiggyBank.
    const suffix = (useLocation().state as { bankSuffix?: string } | null)?.bankSuffix ?? '';

    if (!phone) return <Navigate to="/" replace />;
    const pages = [
        { to: `/analysis${suffix}`, icon: BarChart3, name: 'Graph Analysis', detail: 'Balance, income, and spending charts' },
        { to: `/reports${suffix}`, icon: FileText, name: 'Reports', detail: 'Totals by day, month, and year' },
        { to: '/notes', icon: NotebookPen, name: 'Finance Notes', detail: 'Your saving rules and reminders' },
    ];
    return (
        <main className="container page-layout-container more-page animate-fade-in">
            <h1 className="dashboard-title">More</h1>
            <div className="more-cards">
                {pages.map(({ to, icon: Icon, name, detail }) => (
                    <Link key={name} to={to} state={{ from: '/more' }}>
                        <span className="more-card-icon"><Icon size={22} aria-hidden="true" /></span>
                        <span><strong>{name}</strong><small>{detail}</small></span>
                    </Link>
                ))}
            </div>
            <div className="more-list">
                <button ref={settingsRef} type="button" onClick={() => setSettingsOpen(true)}>
                    <Settings size={20} aria-hidden="true" /><span>Settings</span><ChevronRight size={18} aria-hidden="true" />
                </button>
                <button type="button" onClick={toggleTheme}>
                    {theme === 'dark' ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
                    <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
                </button>
                <button type="button" onClick={logout}><Lock size={20} aria-hidden="true" /><span>Lock</span></button>
            </div>
            {settingsOpen && <SettingsDialog onClose={() => { setSettingsOpen(false); settingsRef.current?.focus(); }} />}
        </main>
    );
};
