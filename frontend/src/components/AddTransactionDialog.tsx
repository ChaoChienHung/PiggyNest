import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { categoriesApi } from '../api/categories';
import { getApiError } from '../api/client';
import { pendingApi } from '../api/pending';
import { transactionsApi } from '../api/transactions';
import { useAuth } from '../context/useAuth';
import type { Category, PiggyBank } from '../types';
import { asDateFormat, formatDate, parseDate, todayIsoDate } from '../utils/dates';
import { displayCurrencyOptions } from '../utils/currency';
import { formatMoney } from '../utils/money';
import { addRecurringEntry, newRecurringDraft } from '../utils/recurringDraft';
import { DateTextField } from './DateTextField';
import { RecurringFields } from './RecurringFields';
import { ThemedSelect } from './ThemedSelect';
import { useDialogKeys } from './useDialogKeys';

interface AddTransactionDialogProps {
    banks: PiggyBank[];
    onClose: () => void;
    /** Called after a save with a short description of what was added. */
    onSaved: (message: string) => void;
}

const NEW_CATEGORY = 'NEW';
const MODES = [['one-time', 'One-time'], ['recurring', 'Recurring'], ['pending', 'Pending']] as const;
type Mode = typeof MODES[number][0];
const lastBankKey = (userId?: number) => `piggynest:last-bank:${userId ?? ''}`;

/** The PiggyBank used last in this browser, if it still exists; otherwise the first one. */
const initialBankId = (banks: PiggyBank[], userId?: number) => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(lastBankKey(userId)); } catch { /* storage is optional */ }
    return String((banks.find(bank => String(bank.id) === saved) ?? banks[0])?.id ?? '');
};

/** Adds one entry to any PiggyBank without opening its page. A recurring entry also starts its schedule. */
export const AddTransactionDialog = ({ banks, onClose, onSaved }: AddTransactionDialogProps) => {
    const { user } = useAuth();
    const dateFormat = asDateFormat(user?.date_format);
    const panelRef = useRef<HTMLDivElement>(null);
    const [mode, setMode] = useState<Mode>('one-time');
    const [schedule, setSchedule] = useState(newRecurringDraft);
    // Currency a schedule is charged in; '' means the PiggyBank's.
    const [chargeCurrency, setChargeCurrency] = useState('');
    const [bankId, setBankId] = useState(() => initialBankId(banks, user?.id));
    const [type, setType] = useState('expense');
    const [amount, setAmount] = useState('');
    const [targetId, setTargetId] = useState('');
    const [received, setReceived] = useState('');
    const [categories, setCategories] = useState<Category[]>([]);
    const [category, setCategory] = useState('');
    const [newCategory, setNewCategory] = useState('');
    const [description, setDescription] = useState('');
    const [dateText, setDateText] = useState(() => formatDate(todayIsoDate(), dateFormat));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const close = () => { if (!busy) onClose(); };
    useDialogKeys(panelRef, close);

    useEffect(() => {
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        panelRef.current?.focus();
        let active = true;
        categoriesApi.list().then(loaded => {
            if (active) setCategories(loaded);
        }).catch(err => {
            if (active) setError(getApiError(err, 'Could not load your categories.'));
        });
        return () => {
            active = false;
            document.body.style.overflow = previousOverflow;
        };
    }, []);

    const bank = banks.find(item => String(item.id) === bankId);
    const pending = mode === 'pending';
    const recurring = mode === 'recurring';
    const foreign = recurring && !!chargeCurrency && chargeCurrency !== bank?.currency;
    const isTransfer = type === 'transfer';
    const target = isTransfer ? banks.find(item => String(item.id) === targetId && item !== bank) : undefined;
    const crossCurrency = !!bank && !!target && target.currency !== bank.currency;

    const resolveCategory = async () => {
        if (category !== NEW_CATEGORY) return category;
        const name = newCategory.trim();
        const existing = categories.find(item => item.name.toLowerCase() === name.toLowerCase());
        if (existing) return existing.name;
        const created = await categoriesApi.create(name);
        // Selected from now on, so a retry after a failed save does not create it twice.
        setCategories(current => [...current, created]);
        setCategory(created.name);
        return created.name;
    };

    const save = async (event: React.FormEvent) => {
        event.preventDefault();
        if (busy || !bank) return;
        const day = dateText.trim() ? parseDate(dateText, dateFormat) : null;
        if (!day && (!pending || dateText.trim())) {
            setError(`Enter a real date in the format ${dateFormat}${pending ? ', or leave it blank if undecided' : ''}.`);
            return;
        }
        if (isTransfer && !target) {
            setError('Choose the PiggyBank to transfer to.');
            return;
        }
        const end = recurring && schedule.end.trim() ? parseDate(schedule.end, dateFormat) : null;
        if (recurring && schedule.end.trim() && !end) {
            setError(`Enter a real end date in the format ${dateFormat}, or leave it blank.`);
            return;
        }
        setBusy(true);
        setError('');
        try {
            const size = Math.abs(Number(amount));
            const signed = type === 'expense' || type === 'transfer_out' ? -size : size;
            let message: string;
            if (target) {
                await transactionsApi.transfer(bank.id, target.id, { amount: size }, description,
                    crossCurrency ? Number(received) : undefined, `${day}T00:00:00`);
                message = `Moved ${formatMoney(size, bank.currency)} from ${bank.name} to ${target.name}.`;
            } else {
                const categoryName = await resolveCategory();
                if (pending) {
                    await pendingApi.create({
                        piggy_bank_id: bank.id, amount: signed, type,
                        category: categoryName || null, description: description || null, expected_date: day,
                    });
                    message = `Added ${formatMoney(signed, bank.currency, true)} to Pending for ${bank.name}.`;
                } else if (recurring) {
                    await addRecurringEntry({
                        bankId: bank.id, size: { amount: signed }, currency: foreign ? chargeCurrency : undefined, type,
                        category: categoryName, description, date: day!, end, draft: schedule,
                    });
                    message = foreign
                        ? `Started a schedule of ${formatMoney(signed, chargeCurrency, true)} for ${bank.name}.`
                        : `Added ${formatMoney(signed, bank.currency, true)} to ${bank.name} and started its schedule.`;
                } else {
                    await transactionsApi.create(bank.id, { amount: signed }, type, description, categoryName, `${day}T00:00:00`);
                    message = `Added ${formatMoney(signed, bank.currency, true)} to ${bank.name}.`;
                }
            }
            try { localStorage.setItem(lastBankKey(user?.id), String(bank.id)); } catch { /* storage is optional */ }
            onSaved(message);
        } catch (err) {
            setError(getApiError(err, 'Could not save this transaction.'));
            setBusy(false);
        }
    };

    const switchMode = (next: Mode) => {
        setMode(next);
        if (next !== 'one-time' && isTransfer) setType('expense');
        if (next === 'pending') setDateText('');
        else if (!dateText.trim()) setDateText(formatDate(todayIsoDate(), dateFormat));
    };

    const labelClass = 'block text-sm font-medium text-text-secondary mb-1';
    const bankOptions = (items: PiggyBank[]) => items.map(item => ({ value: String(item.id), label: `${item.name} (${item.currency})` }));

    return createPortal(
        <div className="modal-backdrop" role="presentation">
            <div ref={panelRef} tabIndex={-1} className="glass-panel utility-modal add-transaction-dialog animate-fade-in"
                role="dialog" aria-modal="true" aria-labelledby="add-transaction-title">
                <div className="utility-modal-header">
                    <h3 id="add-transaction-title" className="text-xl font-bold">Add Transaction</h3>
                    <button type="button" className="btn btn-secondary utility-icon-close" onClick={close} aria-label="Close" title="Close">
                        <X size={18} aria-hidden="true" />
                    </button>
                </div>
                <form className="utility-modal-body transaction-form" onSubmit={save}>
                    <div className="tx-mode-tabs" role="tablist" aria-label="Transaction entry mode">
                        {MODES.map(([value, label]) => (
                            <button key={value} type="button" role="tab" aria-selected={mode === value}
                                className={`tx-mode-tab${mode === value ? ' is-active' : ''}`} onClick={() => switchMode(value)}>
                                {label}
                            </button>
                        ))}
                    </div>
                    <div className="add-transaction-fields">
                        <div>
                            <label htmlFor="add-transaction-bank" className={labelClass}>{isTransfer ? 'Transfer From' : 'PiggyBank'}</label>
                            <ThemedSelect id="add-transaction-bank" value={bankId} onChange={setBankId} options={bankOptions(banks)} />
                        </div>
                        <div>
                            <label htmlFor="add-transaction-type" className={labelClass}>Type</label>
                            <ThemedSelect id="add-transaction-type" value={type} onChange={setType} options={[
                                { value: 'expense', label: 'Expense' },
                                { value: 'income', label: 'Income' },
                                { value: 'transfer_out', label: 'Bank Transfer Out' },
                                { value: 'transfer_in', label: 'Bank Transfer In' },
                                ...(mode === 'one-time' && banks.length > 1 ? [{ value: 'transfer', label: 'PiggyBank Transfer' }] : []),
                            ]} />
                        </div>
                        {isTransfer && (
                            <div>
                                <label htmlFor="add-transaction-target" className={labelClass}>Transfer To</label>
                                <ThemedSelect id="add-transaction-target" value={target ? targetId : ''} onChange={setTargetId}
                                    options={[{ value: '', label: 'Select PiggyBank...' }, ...bankOptions(banks.filter(item => item !== bank))]} />
                            </div>
                        )}
                        <div>
                            <label htmlFor="add-transaction-amount" className={labelClass}>{isTransfer ? 'Amount Sent' : 'Amount'}{!recurring && ` (${bank?.currency})`}</label>
                            <div className={recurring ? 'amount-with-unit' : undefined}>
                                <input id="add-transaction-amount" type="number" inputMode="decimal" min="0.01" step="0.01" required className="input-field"
                                    placeholder="0.00" value={amount} onChange={event => setAmount(event.target.value)} />
                                {recurring && bank && (
                                    <ThemedSelect ariaLabel="Currency charged" value={foreign ? chargeCurrency : bank.currency} onChange={setChargeCurrency}
                                        options={displayCurrencyOptions([bank.currency])} />
                                )}
                            </div>
                        </div>
                        {crossCurrency && (
                            <div>
                                <label htmlFor="add-transaction-received" className={labelClass}>Amount Received ({target?.currency})</label>
                                <input id="add-transaction-received" type="number" inputMode="decimal" min="0.01" step="0.01" required className="input-field"
                                    placeholder="0.00" value={received} onChange={event => setReceived(event.target.value)} />
                            </div>
                        )}
                        {!isTransfer && (
                            <div>
                                <label htmlFor={category === NEW_CATEGORY ? 'add-transaction-new-category' : 'add-transaction-category'} className={labelClass}>Category</label>
                                {category === NEW_CATEGORY ? (
                                    <div className="flex gap-2">
                                        <input id="add-transaction-new-category" type="text" required maxLength={100} autoFocus className="input-field flex-1"
                                            placeholder="New Category..." value={newCategory} onChange={event => setNewCategory(event.target.value)} />
                                        <button type="button" className="btn btn-secondary px-3 text-xs" onClick={() => setCategory('')}>Cancel</button>
                                    </div>
                                ) : (
                                    <ThemedSelect id="add-transaction-category" value={category} onChange={setCategory} options={[
                                        { value: '', label: 'No Category' },
                                        ...categories.map(item => ({ value: item.name, label: item.name })),
                                        { value: NEW_CATEGORY, label: 'Create New Category' },
                                    ]} />
                                )}
                            </div>
                        )}
                        <DateTextField id="add-transaction-date" label={pending ? 'Expected Date (optional)' : `Date (${dateFormat})`}
                            value={dateText} onChange={setDateText} dateFormat={dateFormat} required={!pending} />
                        <div className="tx-form-wide">
                            <label htmlFor="add-transaction-description" className={labelClass}>{isTransfer ? 'Transfer Note' : 'Description'}</label>
                            <input id="add-transaction-description" type="text" maxLength={255} className="input-field" placeholder="Optional notes"
                                value={description} onChange={event => setDescription(event.target.value)} />
                        </div>
                    </div>
                    {recurring && (
                        <RecurringFields idPrefix="add-transaction-recurring" draft={schedule} onChange={setSchedule}
                            entryDate={dateText.trim() ? parseDate(dateText, dateFormat) : null} dateFormat={dateFormat} foreign={foreign} />
                    )}
                    {pending && <p className="text-sm text-text-secondary">It waits in the Pending Cart and does not change the balance until you confirm it.</p>}
                    {error && <p className="utility-error" role="alert">{error}</p>}
                    <div className="add-transaction-actions">
                        <button type="button" className="btn btn-secondary" onClick={close} disabled={busy}>Cancel</button>
                        <button type="submit" className="btn btn-primary" disabled={busy || !bank}>{busy ? 'Saving...' : 'Save'}</button>
                    </div>
                </form>
            </div>
        </div>,
        document.body,
    );
};
