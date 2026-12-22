import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, Plus } from 'lucide-react';
import { getApiError } from '../api/client';
import { pocketsApi } from '../api/pockets';
import type { PiggyBank, SavingsPocket } from '../types';
import { todayIsoDate } from '../utils/dates';
import type { LedgerEntry } from '../utils/ledgerAnalytics';
import { formatMoney } from '../utils/money';
import { bankBalance, summarizePocketBanks } from '../utils/pockets';
import { ConfirmModal } from './ConfirmModal';
import { PlanEditorDialog } from './PlanEditorDialog';
import { TargetProgress } from './TargetProgress';
import { ThemedSelect } from './ThemedSelect';

interface SavingsTargetsProps {
    pockets: SavingsPocket[];
    banks: PiggyBank[];
    entries: LedgerEntry[];
    hidden: boolean;
    onChange: (pockets: SavingsPocket[]) => void;
    /** On a PiggyBank's own page: only its targets, without repeating its name and balance. */
    single?: boolean;
    /** Where to put the New Target button instead of beside the heading. */
    actionSlot?: HTMLElement | null;
}

interface Draft {
    pocket: SavingsPocket | null;
    bankId: number;
    name: string;
    amount: string;
    goal: string;
}

/**
 * Savings targets, called pockets in the code and API: money in a PiggyBank kept for one purpose.
 * They belong to the money, not to a plan, so they stay whichever plan is enabled; plans only fill them.
 * They never create transactions, so the PiggyBank keeps matching the real account.
 */
export const SavingsTargets = ({ pockets, banks, entries, hidden, onChange, single = false, actionSlot }: SavingsTargetsProps) => {
    const [draft, setDraft] = useState<Draft | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<SavingsPocket | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const groups = summarizePocketBanks(pockets, banks, entries);
    const money = (value: number, currency: string) => (hidden ? '****' : formatMoney(value, currency));

    const startNew = (bankId = banks[0]?.id) => {
        if (bankId === undefined) return;
        setError('');
        setDraft({ pocket: null, bankId, name: '', amount: '', goal: '' });
    };

    const startEdit = (pocket: SavingsPocket) => {
        setError('');
        setDraft({
            pocket,
            bankId: pocket.piggy_bank_id,
            name: pocket.name,
            amount: String(pocket.amount),
            goal: pocket.goal != null ? String(pocket.goal) : '',
        });
    };

    const draftBank = draft ? banks.find(bank => bank.id === draft.bankId) : undefined;
    const draftAmount = Number(draft?.amount || 0);
    const draftUnassigned = draft
        ? bankBalance(draft.bankId, entries)
            - pockets.filter(item => item.piggy_bank_id === draft.bankId && item.id !== draft.pocket?.id)
                .reduce((sum, item) => sum + item.amount, 0)
            - (Number.isFinite(draftAmount) ? draftAmount : 0)
        : 0;

    const save = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!draft || busy) return;
        const payload = {
            name: draft.name,
            amount: draftAmount,
            goal: draft.goal.trim() ? Number(draft.goal) : null,
            day: todayIsoDate(),
        };
        setBusy(true);
        setError('');
        try {
            if (draft.pocket) {
                const updated = await pocketsApi.update(draft.pocket.id, payload);
                onChange(pockets.map(item => (item.id === updated.id ? updated : item)));
            } else {
                onChange([...pockets, await pocketsApi.create({ ...payload, piggy_bank_id: draft.bankId })]);
            }
            setDraft(null);
        } catch (err) {
            setError(getApiError(err, 'Could not save the target.'));
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        if (!deleteTarget) return;
        const target = deleteTarget;
        setDeleteTarget(null);
        try {
            await pocketsApi.remove(target.id);
            onChange(pockets.filter(item => item.id !== target.id));
            setDraft(null);
        } catch (err) {
            setError(getApiError(err, 'Could not delete the target.'));
        }
    };

    const newButton = (
        <button
            type="button"
            className={`btn ${actionSlot ? 'btn-primary' : 'btn-secondary'}`}
            disabled={banks.length === 0}
            onClick={() => startNew()}
        >
            <Plus size={16} aria-hidden="true" /> New Target
        </button>
    );

    return (
        <section className={`glass-panel savings-pockets mb-8${single ? ' animate-fade-in' : ''}`} aria-label="Targets">
            <div className="savings-pockets-header">
                <div>
                    {!single && <h2 className="text-xl font-bold">Targets</h2>}
                    <p className="text-sm text-text-secondary">
                        Money kept for one purpose each. Targets stay whichever plan is enabled, and a full one is no longer asked for.
                    </p>
                </div>
                {actionSlot ? createPortal(newButton, actionSlot) : newButton}
            </div>

            {single && groups.length === 0 && <p className="text-muted savings-pockets-empty">No targets yet.</p>}

            {groups.length > 0 && (
                <div className="savings-pockets-grid">
                    {groups.map(({ bank, balance, pockets: own, unassigned }) => (
                        <div key={bank.id} className="savings-pocket-bank">
                            {!single && (
                                <div className="savings-pocket-row">
                                    <h3 className="font-semibold">{bank.name}</h3>
                                    <strong>{money(balance, bank.currency)}</strong>
                                </div>
                            )}
                            <ul>
                                {own.map(pocket => (
                                    <li key={pocket.id}>
                                        <div className="savings-pocket-row">
                                            <span className="savings-pocket-name">{pocket.name}</span>
                                            <span className="savings-pocket-amount">
                                                {money(pocket.amount, bank.currency)}
                                                <button
                                                    type="button"
                                                    className="btn btn-secondary savings-pocket-edit"
                                                    aria-label={`Edit ${pocket.name}`}
                                                    title={`Edit ${pocket.name}`}
                                                    onClick={() => startEdit(pocket)}
                                                >
                                                    <Pencil size={14} aria-hidden="true" />
                                                </button>
                                            </span>
                                        </div>
                                        {pocket.goal != null && (
                                            <TargetProgress saved={pocket.amount} target={pocket.goal} currency={bank.currency} hidden={hidden} />
                                        )}
                                    </li>
                                ))}
                            </ul>
                            <div className="savings-pocket-row savings-pocket-rest">
                                <span className="savings-pocket-name">Unassigned</span>
                                <strong className={unassigned < 0 ? 'text-danger' : ''}>{money(unassigned, bank.currency)}</strong>
                            </div>
                            {unassigned < 0 && (
                                <p className="text-sm text-danger" role="alert">
                                    Your targets hold {money(-unassigned, bank.currency)} more than this PiggyBank has, so savings have been used. Lower a target's saved amount, or top the PiggyBank up.
                                </p>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {draft && draftBank && (
                <PlanEditorDialog
                    title={draft.pocket ? `Edit ${draft.pocket.name}` : 'New Target'}
                    snapshot={JSON.stringify([draft.bankId, draft.name, draft.amount, draft.goal])}
                    busy={busy}
                    error={error}
                    formId="savings-pocket-form"
                    submitLabel={busy ? 'Saving...' : 'Save'}
                    submitDisabled={busy}
                    onClose={() => setDraft(null)}
                    compact
                    summary={draft.pocket && (
                        <button
                            type="button"
                            className="btn btn-secondary savings-pocket-delete"
                            disabled={busy}
                            onClick={() => setDeleteTarget(draft.pocket)}
                        >
                            Delete
                        </button>
                    )}
                >
                    <form id="savings-pocket-form" className="savings-pocket-form" onSubmit={save}>
                        {!single && (
                            <div className="planning-field">
                                <label htmlFor="pocket-bank" className="text-sm">PiggyBank</label>
                                <ThemedSelect
                                    id="pocket-bank"
                                    value={String(draft.bankId)}
                                    disabled={draft.pocket !== null}
                                    options={banks.map(bank => ({ value: String(bank.id), label: bank.name }))}
                                    onChange={value => setDraft({ ...draft, bankId: Number(value) })}
                                />
                            </div>
                        )}
                        <div className="planning-field">
                            <label htmlFor="pocket-name" className="text-sm">Name</label>
                            <input
                                id="pocket-name"
                                className="input-field"
                                value={draft.name}
                                maxLength={100}
                                placeholder="Savings goal"
                                required
                                onChange={event => setDraft({ ...draft, name: event.target.value })}
                            />
                        </div>
                        <div className="planning-field">
                            <label htmlFor="pocket-amount" className="text-sm">Saved now ({draftBank.currency})</label>
                            <input
                                id="pocket-amount"
                                type="number"
                                min="0"
                                step="0.01"
                                className="input-field"
                                value={draft.amount}
                                placeholder="0"
                                onChange={event => setDraft({ ...draft, amount: event.target.value })}
                            />
                        </div>
                        <div className="planning-field">
                            <label htmlFor="pocket-goal" className="text-sm">Target ({draftBank.currency})</label>
                            <input
                                id="pocket-goal"
                                type="number"
                                min="0.01"
                                step="0.01"
                                className="input-field"
                                value={draft.goal}
                                placeholder="15000"
                                required
                                onChange={event => setDraft({ ...draft, goal: event.target.value })}
                            />
                        </div>
                        <p className="text-sm text-text-secondary">
                            Unassigned in {draftBank.name} after this:{' '}
                            <strong className={draftUnassigned < 0 ? 'text-danger' : ''}>{money(draftUnassigned, draftBank.currency)}</strong>
                        </p>
                        <p className="text-sm text-muted">
                            {draft.pocket
                                ? 'A plan that fills this target counts the difference as saved today.'
                                : 'This starting amount is money you already had, so plans do not count it as newly saved.'}
                        </p>
                    </form>
                </PlanEditorDialog>
            )}

            {/* Outside the panel, whose blur would trap a fixed overlay inside it. */}
            {createPortal(
                <ConfirmModal
                    isOpen={deleteTarget !== null}
                    title="Delete Target"
                    message={deleteTarget ? `Delete "${deleteTarget.name}"? Its money stays in the PiggyBank as unassigned, and plans stop filling it.` : ''}
                    variant="danger"
                    confirmText="Delete"
                    onConfirm={() => void remove()}
                    onCancel={() => setDeleteTarget(null)}
                />,
                document.body,
            )}
        </section>
    );
};
