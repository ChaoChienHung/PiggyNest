import { useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { notificationsApi } from '../api/notifications';
import { LEDGER_CHANGED_EVENT } from '../utils/ledgerEvents';
import { NotificationCenterModal } from './NotificationCenterModal';

interface NotificationBellProps {
    className: string;
    /** Shows the name beside the bell, for the side menu. */
    labelled?: boolean;
}

/** Opens the notifications and counts the unread ones. */
export const NotificationBell = ({ className, labelled = false }: NotificationBellProps) => {
    const { pathname } = useLocation();
    const [unread, setUnread] = useState(0);
    const [open, setOpen] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        let active = true;
        const refresh = () => {
            notificationsApi.list().then(data => { if (active) setUnread(data.unread_count); })
                .catch(() => { /* the badge is optional */ });
        };
        refresh();
        window.addEventListener(LEDGER_CHANGED_EVENT, refresh);
        return () => {
            active = false;
            window.removeEventListener(LEDGER_CHANGED_EVENT, refresh);
        };
    }, [pathname]);

    return <>
        <button ref={buttonRef} type="button" className={className} title="Notifications"
            aria-label={`Notifications (${unread} unread)`} onClick={() => setOpen(true)}>
            <Bell size={labelled ? 20 : 18} aria-hidden="true" />
            {labelled && <span className="side-nav-label">Notifications</span>}
            {unread > 0 && <span className="quick-tool-badge">{unread}</span>}
        </button>
        {open && <NotificationCenterModal onUnreadChange={setUnread} onClose={() => {
            setOpen(false);
            buttonRef.current?.focus();
        }} />}
    </>;
};
