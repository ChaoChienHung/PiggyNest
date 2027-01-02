import { useState } from 'react';
import { Pause, Pencil, PiggyBank as PiggyBankIcon, Play, Plus, Square, X, Zap } from 'lucide-react';
import { getApiError } from '../api/client';
import { recurringApi } from '../api/recurring';
import type { PiggyBank, RecurrenceFrequency, RecurrenceStatus, RecurringRule } from '../types';
import { BALANCE_PERCENT, BALANCE_PERCENT_LABEL, percentToMicros } from '../utils/balanceShare';
import { displayCurrencyOptions } from '../utils/currency';
import { formatDate, parseDate, todayIsoDate, type DateFormat } from '../utils/dates';
import { formatMoney } from '../utils/money';
import { MONTH_DAYS, MONTH_NAMES, WEEKDAYS, daysInMonthNoLeap, nextRunOn, repeatDayFrom, type RepeatDay } from '../utils/recurrence';
import { ConfirmModal } from './ConfirmModal';
import { DateTextField } from './DateTextField';
import { PlanEditorDialog } from './PlanEditorDialog';
import { ReminderSelect } from './ReminderSelect';
import { ThemedSelect } from './ThemedSelect';

interface RecurringPlansProps {
    rules: RecurringRule[];
    banks: PiggyBank[];
    categories: string[];
    hidden: boolean;
    dateFormat: DateFormat;
    onChange: (rules: RecurringRule[]) => void;
}

interface AccountDraft {
    bankId: string;
    amount: string;
}

interface Draft {
    rule: RecurringRule | null;
    name: string;
    type: string;
    amount: string;
    /** `amount` is a percentage of the PiggyBank's balance, not money in `currency`. */
    percent: boolean;
    currency: string;
    category: string;
    frequency: RecurrenceFrequency;
    interval: string;
    pick: RepeatDay;
    end: string;
    flexible: boolean;
    confirm: boolean;
    remindDays: number | null;
    accounts: AccountDraft[];
}

const TYPES = [
    { value: 'expense', label: 'Expense' },
    { value: 'income', label: 'Income' },
    { value: 'transfer_out', label: 'Bank Transfer (Out)' },
    { value: 'transfer_in', label: 'Bank Transfer (In)' },
];
const UNITS: Record<RecurrenceFrequency, string> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };
const FREQUENCIES = Object.keys(UNITS) as RecurrenceFrequency[];

const isIncoming = (type: string) => ['income', 'deposit', 'transfer_in'].includes(type);
const minor = (value: string | number) => Math.round(Math.abs(Number(value) || 0) * 100);
const nameOf = (rule: RecurringRule) => rule.description || rule.category || rule.type;
const cadenceOf = (rule: RecurringRule) =>
    rule.interval === 1 ? rule.frequency : `every ${rule.interval} ${UNITS[rule.frequency]}s`;

/** What repeats, when, and which PiggyBanks pay it. Editing a schedule changes only future runs. */
export const RecurringPlans = ({ rules, banks, categories, hidden, dateFormat, onChange }: RecurringPlansProps) => {
    const [draft, setDraft] = useState<Draft | null>(null);
    const [showArchived, setShowArchived] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<RecurringRule | null>(null);
    const [runTarget, setRunTarget] = useState<RecurringRule | null>(null);
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const today = todayIsoDate();
    const money = (value: number, currency: string, sign = false) => (hidden ? '****' : formatMoney(value, currency, sign));
    const archived = rules.filter(rule => rule.status === 'archived');
    const visible = showArchived ? archived : [
        ...rules.filter(rule => rule.status === 'active' || rule.status === 'paused'),
        ...rules.filter(rule => rule.status === 'stopped'),
    ];

    const startNew = () => {
        setError('');
        setDraft({
            rule: null, name: '', type: 'expense', amount: '', percent: false, currency: banks[0]?.currency ?? 'NTD', category: '',
            frequency: 'monthly', interval: '1', pick: repeatDayFrom(today), end: '', flexible: false, confirm: false, remindDays: null,
            accounts: [{ bankId: banks[0] ? String(banks[0].id) : '', amount: '' }],
        });
    };

    const startEdit = (rule: RecurringRule) => {
        setError('');
        setDraft({
            rule,
            name: rule.description ?? '',
            type: rule.type,
            amount: String(Math.abs(rule.balance_percent ?? rule.amount)),
            percent: rule.balance_percent != null,
            currency: rule.currency,
            category: rule.category ?? '',
            frequency: rule.frequency,
            interval: String(rule.interval),
            pick: { ...repeatDayFrom(rule.next_run_date), monthDay: rule.anchor_day },
            end: rule.end_date ? formatDate(rule.end_date, dateFormat) : '',
            flexible: !!rule.flexible_date,
            confirm: !!rule.requires_confirmation,
            remindDays: rule.remind_days ?? null,
            accounts: rule.accounts.length > 0
                ? rule.accounts.map(account => ({ bankId: String(account.piggy_bank_id), amount: String(Math.abs(account.amount)) }))
                : [{ bankId: '', amount: '' }],
        });
    };

    const patch = (change: Partial<Draft>) => setDraft(current => current && { ...current, ...change });
    const patchAccount = (index: number, change: Partial<AccountDraft>) => setDraft(current => {
        if (!current) return current;
        const accounts = current.accounts.map((account, i) => (i === index ? { ...account, ...change } : account));
        // A new schedule is charged in its PiggyBank's currency until another is chosen.
        const before = banks.find(bank => String(bank.id) === current.accounts[0].bankId)?.currency;
        const after = banks.find(bank => String(bank.id) === accounts[0].bankId)?.currency;
        const follows = index === 0 && after && (current.percent || (!current.rule && current.currency === before));
        return { ...current, accounts, currency: follows ? after : current.currency };
    });

    const interval = draft ? Math.min(365, Math.max(1, Math.trunc(Number(draft.interval)) || 1)) : 1;
    const foreign = !!draft?.accounts.some(account => {
        const bank = banks.find(item => String(item.id) === account.bankId);
        return bank && bank.currency !== draft.currency;
    });
    const mustConfirm = !!draft && (draft.flexible || foreign);
    const pending = !!draft && (mustConfirm || draft.confirm);
    const isSplit = !!draft && draft.accounts.length > 1;
    const unassigned = draft && isSplit
        ? minor(draft.amount) - draft.accounts.reduce((sum, account) => sum + minor(account.amount), 0)
        : 0;
    const timingChanged = !!draft && (!draft.rule || draft.frequency !== draft.rule.frequency
        || draft.flexible !== !!draft.rule.flexible_date
        || (!draft.flexible && JSON.stringify(draft.pick)
            !== JSON.stringify({ ...repeatDayFrom(draft.rule.next_run_date), monthDay: draft.rule.anchor_day })));
    const nextRun = !draft ? '' : timingChanged
        ? nextRunOn({
            today, currentRun: draft.rule?.next_run_date ?? null, frequency: draft.frequency, interval,
            pick: draft.pick, flexible: draft.flexible,
        })
        : draft.rule!.next_run_date;
    const dayOptions = draft?.frequency === 'yearly'
        ? Array.from({ length: daysInMonthNoLeap(draft.pick.month) }, (_, i) => i + 1)
        : [...new Set([...MONTH_DAYS, draft?.pick.monthDay ?? 1])];

    const replaceRule = (updated: RecurringRule) => onChange(rules.map(rule => (rule.id === updated.id ? updated : rule)));

    const save = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!draft || busy) return;
        const end = draft.end.trim() ? parseDate(draft.end, dateFormat) : null;
        if (draft.end.trim() && !end) return setError(`End date must use ${dateFormat}.`);
        if (draft.accounts.some(account => !account.bankId)) return setError('Choose a PiggyBank.');
        if (new Set(draft.accounts.map(account => account.bankId)).size !== draft.accounts.length) {
            return setError('Choose each PiggyBank only once.');
        }
        if (isSplit && draft.accounts.some(account => minor(account.amount) === 0)) {
            return setError("Enter an amount for every PiggyBank.");
        }
        if (unassigned !== 0) return setError("The PiggyBanks' amounts must add up to the whole amount.");
        if (draft.percent && percentToMicros(draft.amount) === null) {
            return setError('Enter a percentage above 0 and up to 100, with at most six decimals.');
        }
        const sign = isIncoming(draft.type) ? 1 : -1;
        const signed = (value: string) => (minor(value) / 100) * sign;
        const payload = {
            description: draft.name.trim(),
            type: draft.type,
            ...(draft.percent ? { balance_percent: Number(draft.amount) * sign } : { amount: signed(draft.amount) }),
            currency: draft.currency,
            category: draft.category || null,
            frequency: draft.frequency,
            interval,
            end_date: end,
            flexible_date: draft.flexible,
            requires_confirmation: pending,
            remind_days: draft.remindDays,
            accounts: draft.accounts.map(account => ({
                piggy_bank_id: Number(account.bankId),
                ...(draft.percent ? {} : { amount: signed(isSplit ? account.amount : draft.amount) }),
            })),
        };
        setBusy(true);
        setError('');
        try {
            if (draft.rule) {
                replaceRule(await recurringApi.update(draft.rule.id, {
                    ...payload, ...(timingChanged ? { next_run_date: nextRun } : {}),
                }));
            } else {
                onChange([await recurringApi.create({ ...payload, start_date: nextRun }), ...rules]);
            }
            setDraft(null);
        } catch (err) {
            setError(getApiError(err, 'Could not save the schedule.'));
        } finally {
            setBusy(false);
        }
    };

    const runNow = async () => {
        if (!runTarget) return;
        const target = runTarget;
        setRunTarget(null);
        setBusy(true);
        setError('');
        setMessage('');
        try {
            const saved = await recurringApi.runNow(target.id);
            setMessage(saved.requires_confirmation
                ? `${nameOf(saved)} is waiting in Pending.`
                : `${nameOf(saved)} was added to the ledger.`);
            onChange(await recurringApi.list());
        } catch (err) {
            setError(getApiError(err, 'Could not run the schedule.'));
        } finally {
            setBusy(false);
        }
    };

    const setStatus = async (rule: RecurringRule, status: RecurrenceStatus) => {
        setBusy(true);
        setError('');
        setMessage('');
        try {
            await recurringApi.update(rule.id, { status });
            // Listing also runs what is due, such as runs missed while paused.
            onChange(await recurringApi.list());
        } catch (err) {
            setError(getApiError(err, 'Could not update the schedule.'));
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        if (!deleteTarget) return;
        const target = deleteTarget;
        setDeleteTarget(null);
        setError('');
        try {
            await recurringApi.delete(target.id);
            onChange(rules.filter(rule => rule.id !== target.id));
            setDraft(null);
        } catch (err) {
            setError(getApiError(err, 'Could not delete the schedule.'));
        }
    };

    return (
        <section className="glass-panel goals-panel mb-8" aria-label="Recurring">
            <div className="goals-header">
                <div>
                    <h2 className="text-xl font-bold">{showArchived ? 'Archived' : 'Recurring'}</h2>
                    <p className="text-sm text-text-secondary">
                        {showArchived
                            ? 'Archived schedules still count in recurring statistics. Restoring one brings it back as stopped.'
                            : 'Bills and income that repeat. Changes apply to future runs; past entries stay as they are.'}
                    </p>
                </div>
                <div className="recurring-actions">
                    {(archived.length > 0 || showArchived) && (
                        <button type="button" className="btn btn-secondary" onClick={() => setShowArchived(!showArchived)}>
                            {showArchived ? 'Back to Recurring' : `Archived (${archived.length})`}
                        </button>
                    )}
                    {!showArchived && (
                        <button type="button" className="btn btn-secondary" disabled={banks.length === 0} onClick={startNew}>
                            <Plus size={16} aria-hidden="true" /> New Recurring
                        </button>
                    )}
                </div>
            </div>

            {message && <p className="text-success mt-4" role="status">{message}</p>}
            {error && !draft && <p className="text-danger mt-4" role="alert">{error}</p>}

            {visible.length === 0 ? (
                <p className="text-muted goals-empty">
                    {showArchived ? 'No archived schedules.'
                        : banks.length === 0 ? 'Create a PiggyBank first.' : 'No recurring schedules yet.'}
                </p>
            ) : (
                <div className="utility-list recurring-list">
                    {visible.map(rule => {
                        const ended = rule.status === 'stopped' || rule.status === 'archived';
                        const split = rule.accounts.length > 1;
                        return (
                            <div key={rule.id} className="utility-card">
                                <div className="utility-card-main schedule-main">
                                    <div className="utility-card-info">
                                        <p className="font-semibold">{nameOf(rule)}</p>
                                        <div className="flex items-center gap-2 mt-1">
                                            <span className={`utility-status utility-status-${rule.status}`}>{rule.status}</span>
                                            {rule.accounts.map(account => (
                                                <span key={account.piggy_bank_id} className="utility-pill utility-pill-bank">
                                                    <PiggyBankIcon size={12} aria-hidden="true" />
                                                    <span>
                                                        {account.piggy_bank_name}
                                                        {split && ` ${money(Math.abs(account.amount), rule.currency)}`}
                                                    </span>
                                                </span>
                                            ))}
                                            <span className="utility-pill utility-pill-soft">{cadenceOf(rule)}</span>
                                        </div>
                                        <p className="text-xs text-muted mt-1">
                                            {ended ? 'No future runs' : rule.status === 'paused' ? 'On hold'
                                                : `${rule.requires_confirmation ? 'To Pending' : 'Posts'} on ${formatDate(rule.next_run_date, dateFormat)}`}
                                            {!ended && rule.flexible_date ? ' · date varies' : ''}
                                            {!ended && rule.remind_days ? ` · Reminds ${rule.remind_days} ${rule.remind_days === 1 ? 'day' : 'days'} before` : ''}
                                            {rule.end_date ? ` · Ends ${formatDate(rule.end_date, dateFormat)}` : ''}
                                            {` · Run ${rule.execution_count}×`}
                                        </p>
                                        {!rule.is_covered && !ended && (
                                            <p className="text-sm text-danger mt-1">
                                                A PiggyBank was deleted. Edit this schedule to choose who pays, then resume it.
                                            </p>
                                        )}
                                    </div>
                                    <div className="utility-card-right">
                                        <span className="text-right">
                                            <span className={`font-bold ${(rule.balance_percent ?? rule.amount) >= 0 ? 'text-success' : 'text-danger'}`}>
                                                {rule.balance_percent != null
                                                    ? `${rule.balance_percent > 0 ? '+' : '-'}${Math.abs(rule.balance_percent)}% of balance`
                                                    : money(rule.amount, rule.currency, true)}
                                            </span>
                                            {rule.balance_percent != null && rule.is_covered && (
                                                <span className="utility-estimate-note block">
                                                    ≈ {money(rule.amount, rule.currency)} today (estimate)
                                                </span>
                                            )}
                                            {rule.accounts.filter(account => account.estimated_amount != null).map(account => (
                                                <span key={account.piggy_bank_id} className="utility-estimate-note block">
                                                    ≈ {money(account.estimated_amount!, account.piggy_bank_currency)} (estimate)
                                                </span>
                                            ))}
                                        </span>
                                        <div className="recurring-actions">
                                            {rule.status !== 'archived' && rule.is_covered && (
                                                <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setRunTarget(rule)}>
                                                    <Zap size={13} aria-hidden="true" /> Run now
                                                </button>
                                            )}
                                            {rule.status === 'stopped' && rule.is_covered && (
                                                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => setStatus(rule, 'active')}>
                                                    <Play size={13} aria-hidden="true" /> Restart
                                                </button>
                                            )}
                                            {rule.status === 'active' && (
                                                <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setStatus(rule, 'paused')}>
                                                    <Pause size={13} aria-hidden="true" /> Pause
                                                </button>
                                            )}
                                            {rule.status === 'paused' && rule.is_covered && (
                                                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => setStatus(rule, 'active')}>
                                                    <Play size={13} aria-hidden="true" /> Resume
                                                </button>
                                            )}
                                            {!ended && (
                                                <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setStatus(rule, 'stopped')}>
                                                    <Square size={13} aria-hidden="true" /> Stop
                                                </button>
                                            )}
                                            {ended && (
                                                <button
                                                    type="button"
                                                    className="btn btn-secondary"
                                                    disabled={busy}
                                                    onClick={() => setStatus(rule, rule.status === 'archived' ? 'stopped' : 'archived')}
                                                >
                                                    {rule.status === 'archived' ? 'Restore' : 'Archive'}
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                className="btn btn-secondary"
                                                disabled={busy}
                                                aria-label={`Edit ${nameOf(rule)}`}
                                                title={`Edit ${nameOf(rule)}`}
                                                onClick={() => startEdit(rule)}
                                            >
                                                <Pencil size={14} aria-hidden="true" />
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {draft && (
                <PlanEditorDialog
                    title={draft.rule ? `Edit ${nameOf(draft.rule)}` : 'New Recurring'}
                    snapshot={JSON.stringify({ ...draft, rule: null })}
                    busy={busy}
                    error={error}
                    formId="recurring-form"
                    submitLabel={busy ? 'Saving...' : 'Save'}
                    submitDisabled={busy}
                    onClose={() => { setDraft(null); setError(''); }}
                    compact
                    summary={draft.rule && (
                        <button type="button" className="btn btn-secondary goal-delete" disabled={busy} onClick={() => setDeleteTarget(draft.rule)}>
                            Delete
                        </button>
                    )}
                >
                    <form id="recurring-form" className="goal-form recurring-form" onSubmit={save}>
                        <div className="planning-field">
                            <label htmlFor="recurring-name" className="text-sm">Name</label>
                            <input
                                id="recurring-name"
                                className="input-field"
                                value={draft.name}
                                maxLength={255}
                                placeholder="Rental"
                                required
                                onChange={event => patch({ name: event.target.value })}
                            />
                        </div>
                        <div className="planning-field">
                            <label htmlFor="recurring-type" className="text-sm">Type</label>
                            <ThemedSelect id="recurring-type" value={draft.type} options={TYPES} onChange={type => patch({ type })} />
                        </div>
                        <div className="planning-field">
                            <label htmlFor="recurring-amount" className="text-sm">Amount</label>
                            <input
                                id="recurring-amount"
                                type="number"
                                min={draft.percent ? '0.000001' : '0.01'}
                                max={draft.percent ? '100' : undefined}
                                step={draft.percent ? 'any' : '0.01'}
                                className="input-field"
                                value={draft.amount}
                                required
                                onChange={event => patch({ amount: event.target.value })}
                            />
                        </div>
                        <div className="planning-field">
                            <label htmlFor="recurring-currency" className="text-sm">Amount unit</label>
                            <ThemedSelect
                                id="recurring-currency"
                                value={draft.percent ? BALANCE_PERCENT : draft.currency}
                                options={[
                                    ...displayCurrencyOptions(banks.map(bank => bank.currency), draft.currency),
                                    { value: BALANCE_PERCENT, label: BALANCE_PERCENT_LABEL, disabled: isSplit },
                                ]}
                                onChange={unit => patch(unit === BALANCE_PERCENT
                                    ? {
                                        percent: true,
                                        currency: banks.find(bank => String(bank.id) === draft.accounts[0].bankId)?.currency ?? draft.currency,
                                    }
                                    : { percent: false, currency: unit })}
                            />
                        </div>
                        {draft.percent && (
                            <p className="text-sm text-text-secondary" role="note">
                                Each run takes this share of the PiggyBank's balance on its own date. A run is skipped while the balance is zero or below.
                            </p>
                        )}
                        <div className="planning-field">
                            <label htmlFor="recurring-category" className="text-sm">Category</label>
                            <ThemedSelect
                                id="recurring-category"
                                value={draft.category}
                                options={[
                                    { value: '', label: 'No category' },
                                    ...[...new Set([...categories, ...(draft.category ? [draft.category] : [])])]
                                        .map(name => ({ value: name, label: name })),
                                ]}
                                onChange={category => patch({ category })}
                            />
                        </div>

                        <fieldset className="recurring-group">
                            <legend>{isIncoming(draft.type) ? 'Paid into' : 'Paid from'}</legend>
                            {draft.accounts.map((account, index) => (
                                <div key={index} className={`recurring-account${isSplit ? ' is-split' : ''}`}>
                                    <ThemedSelect
                                        ariaLabel={`PiggyBank ${index + 1}`}
                                        value={account.bankId}
                                        options={[
                                            ...(account.bankId ? [] : [{ value: '', label: 'Choose a PiggyBank', disabled: true }]),
                                            ...banks.map(bank => ({
                                                value: String(bank.id),
                                                label: `${bank.name} (${bank.currency})`,
                                                disabled: draft.accounts.some((other, i) => i !== index && other.bankId === String(bank.id)),
                                            })),
                                        ]}
                                        onChange={bankId => patchAccount(index, { bankId })}
                                    />
                                    {isSplit && (
                                        <>
                                            <input
                                                type="number"
                                                min="0.01"
                                                step="0.01"
                                                className="input-field"
                                                aria-label={`Amount for PiggyBank ${index + 1} (${draft.currency})`}
                                                placeholder={draft.currency}
                                                value={account.amount}
                                                onChange={event => patchAccount(index, { amount: event.target.value })}
                                            />
                                            <button
                                                type="button"
                                                className="btn btn-secondary"
                                                aria-label={`Remove PiggyBank ${index + 1}`}
                                                onClick={() => patch({ accounts: draft.accounts.filter((_, i) => i !== index) })}
                                            >
                                                <X size={14} aria-hidden="true" />
                                            </button>
                                        </>
                                    )}
                                </div>
                            ))}
                            {unassigned !== 0 && (
                                <p className="text-sm text-danger" role="status">
                                    {formatMoney(Math.abs(unassigned) / 100, draft.currency)} {unassigned > 0 ? 'still to assign' : 'too much'}
                                </p>
                            )}
                            {!draft.percent && draft.accounts.length < banks.length && (
                                <button
                                    type="button"
                                    className="btn btn-secondary recurring-split"
                                    onClick={() => patch({
                                        accounts: [
                                            ...(isSplit ? draft.accounts : [{ ...draft.accounts[0], amount: '' }]),
                                            { bankId: '', amount: isSplit && unassigned > 0 ? String(unassigned / 100) : '' },
                                        ],
                                    })}
                                >
                                    <Plus size={14} aria-hidden="true" /> {isSplit ? 'Add another PiggyBank' : 'Split between PiggyBanks'}
                                </button>
                            )}
                        </fieldset>

                        <fieldset className="recurring-group">
                            <legend>When</legend>
                            <div className="recurring-timing">
                                <div className="planning-field">
                                    <label htmlFor="recurring-interval" className="text-sm">Every</label>
                                    <input
                                        id="recurring-interval"
                                        type="number"
                                        min="1"
                                        max="365"
                                        className="input-field"
                                        value={draft.interval}
                                        required
                                        onChange={event => patch({ interval: event.target.value })}
                                    />
                                </div>
                                <div className="planning-field">
                                    <label htmlFor="recurring-unit" className="text-sm">Unit</label>
                                    <ThemedSelect
                                        id="recurring-unit"
                                        value={draft.frequency}
                                        options={FREQUENCIES.map(value => ({ value, label: UNITS[value] + (interval === 1 ? '' : 's') }))}
                                        onChange={value => patch({ frequency: value as RecurrenceFrequency })}
                                    />
                                </div>
                                {!draft.flexible && draft.frequency === 'yearly' && (
                                    <div className="planning-field">
                                        <label htmlFor="recurring-month" className="text-sm">Month</label>
                                        <ThemedSelect
                                            id="recurring-month"
                                            value={String(draft.pick.month)}
                                            options={MONTH_NAMES.map((name, i) => ({ value: String(i + 1), label: name }))}
                                            onChange={value => patch({ pick: {
                                                ...draft.pick, month: Number(value),
                                                monthDay: Math.min(draft.pick.monthDay, daysInMonthNoLeap(Number(value))),
                                            } })}
                                        />
                                    </div>
                                )}
                                {!draft.flexible && draft.frequency === 'weekly' && (
                                    <div className="planning-field">
                                        <label htmlFor="recurring-weekday" className="text-sm">On</label>
                                        <ThemedSelect
                                            id="recurring-weekday"
                                            value={String(draft.pick.weekday)}
                                            options={WEEKDAYS.map((name, i) => ({ value: String(i), label: name }))}
                                            onChange={value => patch({ pick: { ...draft.pick, weekday: Number(value) } })}
                                        />
                                    </div>
                                )}
                                {!draft.flexible && (draft.frequency === 'monthly' || draft.frequency === 'yearly') && (
                                    <div className="planning-field">
                                        <label htmlFor="recurring-day" className="text-sm">On</label>
                                        <ThemedSelect
                                            id="recurring-day"
                                            value={String(draft.pick.monthDay)}
                                            options={dayOptions.map(day => ({ value: String(day), label: `Day ${day}` }))}
                                            onChange={value => patch({ pick: { ...draft.pick, monthDay: Number(value) } })}
                                        />
                                    </div>
                                )}
                            </div>
                            <label className="planning-activate-checkbox">
                                <input type="checkbox" checked={draft.flexible} onChange={event => patch({ flexible: event.target.checked })} />
                                <span>The real date varies</span>
                            </label>
                            <DateTextField
                                id="recurring-end"
                                label="End Date (optional)"
                                value={draft.end}
                                onChange={end => patch({ end })}
                                dateFormat={dateFormat}
                            />
                        </fieldset>

                        <fieldset className="recurring-group">
                            <legend>When it is due</legend>
                            <div className="planning-mode-toggle" role="group" aria-label="When it is due">
                                {[false, true].map(value => (
                                    <button
                                        key={String(value)}
                                        type="button"
                                        aria-pressed={pending === value}
                                        disabled={mustConfirm && !value}
                                        className={`btn ${pending === value ? 'btn-primary' : 'btn-secondary'}`}
                                        onClick={() => patch({ confirm: value })}
                                    >
                                        {value ? 'Add to Pending' : 'Post automatically'}
                                    </button>
                                ))}
                            </div>
                            <p className="text-sm text-muted">
                                {foreign ? "Can't post automatically: a PiggyBank uses another currency, so you confirm the amount your bank charged. "
                                    : draft.flexible ? 'Can\'t post automatically while "The real date varies" is ticked: you enter the date when you confirm. ' : ''}
                                Next: {formatDate(nextRun, dateFormat)}
                                {nextRun <= today && ' (as soon as you save)'}
                            </p>
                            <div className="planning-field">
                                <label htmlFor="recurring-remind" className="text-sm">Remind me (optional)</label>
                                <ReminderSelect id="recurring-remind" value={draft.remindDays} onChange={remindDays => patch({ remindDays })} />
                            </div>
                        </fieldset>
                    </form>
                </PlanEditorDialog>
            )}

            <ConfirmModal
                isOpen={runTarget !== null}
                title={`Run ${runTarget ? nameOf(runTarget) : ''} now?`}
                message={runTarget
                    ? `${runTarget.requires_confirmation ? 'One entry goes to Pending for you to confirm' : 'One entry is added to the ledger'}, dated today. ${runTarget.status === 'active' ? `The next run stays on ${formatDate(runTarget.next_run_date, dateFormat)}.` : `The schedule stays ${runTarget.status}.`}`
                    : ''}
                variant="info"
                confirmText="Run now"
                onConfirm={() => void runNow()}
                onCancel={() => setRunTarget(null)}
            />

            <ConfirmModal
                isOpen={deleteTarget !== null}
                title="Delete schedule permanently?"
                message={deleteTarget
                    ? `Deleting “${nameOf(deleteTarget)}” cannot be undone. Past entries stay in your ledger and count as one-time in statistics.`
                    : ''}
                variant="danger"
                confirmText="Delete"
                onConfirm={() => void remove()}
                onCancel={() => setDeleteTarget(null)}
            />
        </section>
    );
};
