import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { categoriesApi } from '../api/categories';
import { getApiError } from '../api/client';
import { pendingApi } from '../api/pending';
import { piggybanksApi } from '../api/piggybanks';
import { recurringApi } from '../api/recurring';
import { FloatingTools } from '../components/FloatingTools';
import { PendingQueue } from '../components/PendingQueue';
import { RecurringPlans } from '../components/RecurringPlans';
import { useAuth } from '../context/useAuth';
import type { PendingTransaction, PiggyBank, RecurringRule } from '../types';
import { asDateFormat } from '../utils/dates';
import { announceLedgerChange } from '../utils/ledgerEvents';

const SECTIONS = { pending: 'Pending', recurring: 'Recurring' } as const;
type Section = keyof typeof SECTIONS;

/** Everything on its way into the ledger: entries to confirm, and the schedules that create them. */
export const LedgerQueue = () => {
    const { user } = useAuth();
    const dateFormat = asDateFormat(user?.date_format);
    const location = useLocation();
    const backTarget = (location.state as { from?: string } | null)?.from ?? '/';
    const [params, setParams] = useSearchParams();
    const section: Section = params.get('section') === 'recurring' ? 'recurring' : 'pending';

    const [banks, setBanks] = useState<PiggyBank[]>([]);
    const [pending, setPending] = useState<PendingTransaction[]>([]);
    const [rules, setRules] = useState<RecurringRule[]>([]);
    const [categories, setCategories] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const load = useCallback(async () => {
        try {
            // Listing PiggyBanks also runs due schedules, so it goes first.
            const loadedBanks = await piggybanksApi.list();
            const [loadedPending, loadedRules, loadedCategories] = await Promise.all([
                pendingApi.list('pending'), recurringApi.list(), categoriesApi.list(),
            ]);
            setBanks(loadedBanks);
            setPending(loadedPending);
            setRules(loadedRules);
            setCategories(loadedCategories.map(category => category.name));
            setError('');
        } catch (err) {
            setError(getApiError(err, 'Failed to load Ledger Queue.'));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const counts: Record<Section, number> = {
        pending: pending.length,
        recurring: rules.filter(rule => rule.status === 'active').length,
    };

    return (
        <main className="container page-layout-container with-floating-tools animate-fade-in nav-root-page ledger-queue-page">
            <header className="reports-header">
                <div>
                    <Link to={backTarget} className="text-accent-primary">← Back</Link>
                    <h1 className="dashboard-title">Ledger Queue</h1>
                    <p className="text-text-secondary">
                        Entries waiting for you to confirm, and the recurring schedules that create them.
                    </p>
                </div>
            </header>

            <div className="planning-section-bar">
                <div className="utility-tabs" role="tablist" aria-label="Ledger Queue sections">
                    {(Object.keys(SECTIONS) as Section[]).map(item => (
                        <button
                            key={item}
                            type="button"
                            role="tab"
                            aria-selected={section === item}
                            className={`utility-tab${section === item ? ' is-active' : ''}`}
                            onClick={() => setParams(item === 'pending' ? {} : { section: item }, { replace: true, state: location.state })}
                        >
                            {SECTIONS[item]}
                            <span className="utility-tab-count">{counts[item]}</span>
                        </button>
                    ))}
                </div>
            </div>

            {error && <div className="utility-error mb-6" role="alert">{error}</div>}

            {loading ? (
                <p className="text-muted">Loading...</p>
            ) : (
                <div role="tabpanel" aria-label={SECTIONS[section]}>
                    {section === 'pending' ? (
                        <PendingQueue items={pending} banks={banks} dateFormat={dateFormat} onChanged={() => { announceLedgerChange(); return load(); }} />
                    ) : (
                        <RecurringPlans
                            rules={rules}
                            banks={banks}
                            categories={categories}
                            hidden={user?.net_worth_hidden ?? false}
                            dateFormat={dateFormat}
                            // A new or changed schedule can already be due, which adds to Pending.
                            onChange={next => { setRules(next); load().then(announceLedgerChange); }}
                        />
                    )}
                </div>
            )}

            <FloatingTools />
        </main>
    );
};
