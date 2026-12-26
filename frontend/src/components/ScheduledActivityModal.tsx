import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
    Check,
    ClipboardList,
    PiggyBank as PiggyBankIcon,
    Trash2,
    X,
} from 'lucide-react';
import { pendingApi } from '../api/pending';
import { piggybanksApi } from '../api/piggybanks';
import { getApiError } from '../api/client';
import type { PendingTransaction, PiggyBank } from '../types';
import { useAuth } from '../context/useAuth';
import { asDateFormat, formatDate, parseDate, todayIsoDate } from '../utils/dates';
import { formatMoney, impliedRateLabel } from '../utils/money';
import { DateTextField } from './DateTextField';
import { ThemedSelect } from './ThemedSelect';

interface ScheduledActivityModalProps {
    onClose: () => void;
    onChanged: () => void;
}

export const ScheduledActivityModal: React.FC<ScheduledActivityModalProps> = ({
    onClose,
    onChanged,
}) => {
    const { user } = useAuth();
    const dateFormat = asDateFormat(user?.date_format);

    const [pendingItems, setPendingItems] = useState<PendingTransaction[]>([]);
    const [banks, setBanks] = useState<PiggyBank[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [busyId, setBusyId] = useState<number | null>(null);

    // Inline confirmation state for pending item
    const [confirmingId, setConfirmingId] = useState<number | null>(null);
    const [confirmDateText, setConfirmDateText] = useState('');
    const [confirmAmount, setConfirmAmount] = useState('');
    const [confirmBankId, setConfirmBankId] = useState('');

    const loadAll = async () => {
        try {
            // Listing PiggyBanks also runs due schedules, so their new items are in the next list.
            setBanks(await piggybanksApi.list());
            setPendingItems(await pendingApi.list('pending'));
        } catch (err) {
            setError(getApiError(err, 'Failed to load Ledger Queue.'));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadAll();
    }, []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const startConfirm = (item: PendingTransaction) => {
        setError('');
        setConfirmingId(item.id);
        // A flexible-date recurring run leaves the date empty so the real charge date is entered.
        setConfirmDateText(
            item.expected_date
                ? formatDate(item.expected_date, dateFormat)
                : item.recurring_scheduled_date ? '' : formatDate(todayIsoDate(), dateFormat),
        );
        setConfirmAmount(String(Math.abs(item.amount)));
        setConfirmBankId(String(item.piggy_bank_id));
    };

    const handleConfirm = async (item: PendingTransaction) => {
        setError('');
        const parsedDate = parseDate(confirmDateText, dateFormat);
        if (!parsedDate) {
            setError(`Settlement date must use ${dateFormat}.`);
            return;
        }
        const numeric = Math.abs(Number(confirmAmount));
        if (!numeric || Number.isNaN(numeric)) {
            setError('Please enter a valid positive amount.');
            return;
        }
        const signed = item.amount >= 0 ? numeric : -numeric;
        setBusyId(item.id);
        try {
            await pendingApi.confirm(item.id, {
                date: `${parsedDate}T00:00:00`,
                amount: signed,
                piggy_bank_id: Number(confirmBankId),
            });
            setConfirmingId(null);
            await loadAll();
            onChanged();
        } catch (err) {
            setError(getApiError(err, 'Failed to confirm pending transaction.'));
        } finally {
            setBusyId(null);
        }
    };

    const handleDeletePending = async (id: number) => {
        setError('');
        setBusyId(id);
        try {
            await pendingApi.delete(id);
            if (confirmingId === id) setConfirmingId(null);
            await loadAll();
            onChanged();
        } catch (err) {
            setError(getApiError(err, 'Failed to remove pending transaction.'));
        } finally {
            setBusyId(null);
        }
    };

    /** `2026-12-08` → `Dec 2026`: the period a flexible-date run belongs to. */
    const periodLabel = (iso: string) =>
        new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

    return createPortal(
        <div
            className="modal-backdrop"
            role="presentation"
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
            <div
                className="glass-panel utility-modal animate-fade-in"
                role="dialog"
                aria-modal="true"
                aria-labelledby="ledger-queue-title"
            >
                <div className="utility-modal-header">
                    <div className="flex items-center gap-3">
                        <ClipboardList size={22} className="text-accent-primary" />
                        <div>
                            <h2 id="ledger-queue-title" className="text-xl font-bold" style={{ marginBottom: 0 }}>
                                Ledger Queue
                            </h2>
                            <p className="text-xs text-muted">
                                Pending entries waiting for you to confirm. Set up repeating ones in{' '}
                                <Link to="/planning?section=recurring" style={{ textDecoration: 'underline' }} onClick={onClose}>Recurring</Link>.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        className="btn btn-secondary utility-icon-close"
                        onClick={onClose}
                        aria-label="Close Ledger Queue"
                    >
                        <X size={18} />
                    </button>
                </div>

                {error && <div className="utility-error" role="alert">{error}</div>}

                <div className="utility-modal-body">
                    {loading ? (
                        <p className="text-muted text-center p-6">Loading...</p>
                    ) : pendingItems.length === 0 ? (
                            <div className="text-center p-8 text-muted">
                                <p className="font-semibold mb-1">No pending transactions</p>
                                <p className="text-sm">Add delayed payments from the Pending tab inside Add New Transaction.</p>
                            </div>
                        ) : (
                            <div className="utility-list">
                                {pendingItems.map((item) => {
                                    const currency = item.piggy_bank_currency || 'USD';
                                    const bankLabel = item.piggy_bank_name
                                        ? `${item.piggy_bank_name} (${currency})`
                                        : `PiggyBank #${item.piggy_bank_id}`;
                                    const isConfirming = confirmingId === item.id;
                                    const chargedCurrency = banks.find(bank => String(bank.id) === confirmBankId)?.currency ?? currency;
                                    // The charge as planned, when the chosen PiggyBank uses another currency.
                                    const planned = item.original_amount != null && item.original_currency
                                        ? { amount: item.original_amount, currency: item.original_currency }
                                        : { amount: item.amount, currency };
                                    const isForeign = planned.currency !== chargedCurrency;
                                    return (
                                        <div key={item.id} className="utility-card">
                                            <div className="utility-card-main schedule-main">
                                                <div className="utility-card-info">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span className="utility-pill utility-pill-bank">
                                                            <PiggyBankIcon size={12} aria-hidden="true" />
                                                            <span>{bankLabel}</span>
                                                        </span>
                                                        {item.category && <span className="utility-pill utility-pill-soft">{item.category}</span>}
                                                        <span className="text-xs text-muted">
                                                            {item.expected_date
                                                                ? `Expected: ${formatDate(item.expected_date, dateFormat)}`
                                                                : item.recurring_scheduled_date
                                                                    ? `${periodLabel(item.recurring_scheduled_date)} run · date undecided`
                                                                    : 'Date undecided'}
                                                        </span>
                                                    </div>
                                                    <p className="font-semibold mt-1">
                                                        {item.description || item.category || item.type}
                                                    </p>
                                                </div>
                                                <div className="utility-card-right">
                                                    {item.original_amount != null && item.original_currency ? (
                                                        <span className="text-right">
                                                            <span className={`font-bold ${item.amount >= 0 ? 'text-success' : 'text-danger'}`}>
                                                                {formatMoney(item.original_amount, item.original_currency, true)}
                                                            </span>
                                                            <span className="utility-estimate-note block">
                                                                ≈ {formatMoney(item.amount, currency)} (estimate)
                                                            </span>
                                                        </span>
                                                    ) : (
                                                        <span className={`font-bold ${item.amount >= 0 ? 'text-success' : 'text-danger'}`}>
                                                            {formatMoney(item.amount, currency, true)}
                                                        </span>
                                                    )}
                                                    <div className="flex items-center gap-2">
                                                        <button
                                                            type="button"
                                                            className="btn btn-primary"
                                                            style={{ padding: '0.38rem 0.75rem', fontSize: '0.82rem' }}
                                                            disabled={busyId === item.id}
                                                            onClick={() => isConfirming ? setConfirmingId(null) : startConfirm(item)}
                                                        >
                                                            <Check size={14} /> {isConfirming ? 'Cancel' : 'Confirm'}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn btn-secondary"
                                                            style={{ padding: '0.38rem 0.55rem' }}
                                                            disabled={busyId === item.id}
                                                            aria-label={`Delete pending item ${item.description || item.id}`}
                                                            onClick={() => handleDeletePending(item.id)}
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>

                                            {isConfirming && (
                                                <div className="utility-confirm-row">
                                                    <div>
                                                        <label
                                                            htmlFor={`confirm-bank-${item.id}`}
                                                            className="block text-xs font-medium text-text-secondary mb-1"
                                                        >
                                                            PiggyBank
                                                        </label>
                                                        <ThemedSelect
                                                            id={`confirm-bank-${item.id}`}
                                                            value={confirmBankId}
                                                            options={banks.map(bank => ({ value: String(bank.id), label: `${bank.name} (${bank.currency})` }))}
                                                            onChange={value => {
                                                                const next = banks.find(bank => String(bank.id) === value)?.currency;
                                                                if (next !== chargedCurrency) {
                                                                    setConfirmAmount(next === currency ? String(Math.abs(item.amount))
                                                                        : next === planned.currency ? String(Math.abs(planned.amount)) : '');
                                                                }
                                                                setConfirmBankId(value);
                                                            }}
                                                        />
                                                    </div>
                                                    <DateTextField
                                                        id={`confirm-date-${item.id}`}
                                                        label={`Settlement Date (${dateFormat})`}
                                                        value={confirmDateText}
                                                        onChange={setConfirmDateText}
                                                        dateFormat={dateFormat}
                                                    />
                                                    <div>
                                                        <label
                                                            htmlFor={`confirm-amount-${item.id}`}
                                                            className="block text-xs font-medium text-text-secondary mb-1"
                                                        >
                                                            {isForeign ? `Amount charged (${chargedCurrency})` : `Final Amount (${chargedCurrency})`}
                                                        </label>
                                                        <input
                                                            id={`confirm-amount-${item.id}`}
                                                            type="number"
                                                            step="0.01"
                                                            min="0.01"
                                                            className="input-field"
                                                            value={confirmAmount}
                                                            onChange={(e) => setConfirmAmount(e.target.value)}
                                                        />
                                                    </div>
                                                    <button
                                                        type="button"
                                                        className="btn btn-primary"
                                                        disabled={busyId === item.id}
                                                        onClick={() => handleConfirm(item)}
                                                    >
                                                        {busyId === item.id ? 'Posting...' : 'Post to Ledger'}
                                                    </button>
                                                </div>
                                            )}
                                            {isConfirming && isForeign && Number(confirmAmount) > 0 && (
                                                <p className="utility-estimate-note mt-2">
                                                    Enter the {chargedCurrency} amount your bank charged for{' '}
                                                    {formatMoney(Math.abs(planned.amount), planned.currency)}:{' '}
                                                    {impliedRateLabel(Number(confirmAmount), planned.amount, chargedCurrency, planned.currency)}.
                                                    {' '}Once posted, it stays fixed even if rates change.
                                                </p>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                    )}
                </div>
            </div>
        </div>,
        document.body,
    );
};
