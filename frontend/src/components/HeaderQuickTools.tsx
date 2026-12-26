import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bell, ClipboardList, Moon, Sun } from 'lucide-react';
import { pendingApi } from '../api/pending';
import { notificationsApi } from '../api/notifications';
import { useTheme } from '../context/ThemeContext';
import { NotificationCenterModal } from './NotificationCenterModal';

interface HeaderQuickToolsProps {
    refreshSignal?: number;
    children?: React.ReactNode;
}

/**
 * Shared header action layout (right-edge inward: Settings/Logout -> Dark Mode -> Ledger Queue -> Notifications):
 * [Notifications] [Ledger Queue] [Dark Mode] [Settings / Logout]
 */
export const HeaderQuickTools: React.FC<HeaderQuickToolsProps> = ({
    refreshSignal = 0,
    children,
}) => {
    const { theme, toggleTheme } = useTheme();
    const [pendingCount, setPendingCount] = useState(0);
    const [unreadCount, setUnreadCount] = useState(0);
    const [notificationsOpen, setNotificationsOpen] = useState(false);
    const { pathname } = useLocation();

    useEffect(() => {
        let cancelled = false;
        Promise.all([pendingApi.list('pending'), notificationsApi.list()])
            .then(([pendingList, notifData]) => {
                if (cancelled) return;
                setPendingCount(pendingList.length);
                setUnreadCount(notifData.unread_count);
            })
            .catch(() => {
                // Silently ignore badge fetch errors when offline or unauthenticated
            });
        return () => {
            cancelled = true;
        };
    }, [refreshSignal]);

    return (
        <>
            <button
                type="button"
                className="btn btn-secondary quick-tool-btn"
                onClick={() => setNotificationsOpen(true)}
                aria-label={`Notifications (${unreadCount} unread)`}
                title="Notifications"
            >
                <Bell size={18} />
                {unreadCount > 0 && <span className="quick-tool-badge">{unreadCount}</span>}
            </button>

            <Link
                to="/ledger-queue"
                state={{ from: pathname }}
                className="btn btn-secondary quick-tool-btn"
                aria-label={`Ledger Queue (${pendingCount} pending)`}
                title="Ledger Queue"
            >
                <ClipboardList size={18} />
                {pendingCount > 0 && <span className="quick-tool-badge">{pendingCount}</span>}
            </Link>

            <button
                type="button"
                className="btn btn-secondary quick-tool-btn"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
                {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>

            {children}

            {notificationsOpen && (
                <NotificationCenterModal
                    onClose={() => setNotificationsOpen(false)}
                    onUnreadChange={setUnreadCount}
                />
            )}
        </>
    );
};
