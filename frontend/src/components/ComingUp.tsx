import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { pendingApi } from '../api/pending';
import { recurringApi } from '../api/recurring';
import { formatDate, todayIsoDate, type DateFormat } from '../utils/dates';
import { LEDGER_CHANGED_EVENT } from '../utils/ledgerEvents';
import { formatMoney } from '../utils/money';
import { dueLabel, upcomingItems, type UpcomingItem } from '../utils/upcoming';

const SHOWN = 5;

/** What is overdue or dated within a week. Render it after the PiggyBanks load, which runs due schedules. */
export const ComingUp = ({ hidden, dateFormat }: { hidden: boolean; dateFormat: DateFormat }) => {
    const [items, setItems] = useState<UpcomingItem[]>([]);

    useEffect(() => {
        let active = true;
        const load = () => {
            Promise.all([pendingApi.list('pending'), recurringApi.list()])
                .then(([pending, rules]) => { if (active) setItems(upcomingItems(pending, rules, todayIsoDate())); })
                .catch(err => console.error('Could not load what is coming up', err));
        };
        load();
        window.addEventListener(LEDGER_CHANGED_EVENT, load);
        return () => {
            active = false;
            window.removeEventListener(LEDGER_CHANGED_EVENT, load);
        };
    }, []);

    if (!items.length) return null;
    return (
        <section className="coming-up" aria-labelledby="coming-up-title">
            <h3 id="coming-up-title" className="dashboard-section-title">Coming Up</h3>
            <ul className="coming-up-list">
                {items.slice(0, SHOWN).map(item => (
                    <li key={item.key}>
                        <Link to={item.source === 'pending' ? '/ledger-queue' : '/ledger-queue?section=recurring'}>
                            <span className="coming-up-name">{item.label}</span>
                            <strong className="coming-up-amount">{hidden ? '****' : formatMoney(item.amount, item.currency, true)}</strong>
                            <span className="coming-up-account">{item.account}</span>
                            <span className={`coming-up-due${item.days < 0 ? ' is-overdue' : ''}`} title={formatDate(item.day, dateFormat)}>{dueLabel(item.days)}</span>
                        </Link>
                    </li>
                ))}
            </ul>
            {items.length > SHOWN && <Link to="/ledger-queue" className="coming-up-more">{items.length - SHOWN} more in Ledger Queue</Link>}
        </section>
    );
};
