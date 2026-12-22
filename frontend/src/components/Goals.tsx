import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, Plus } from 'lucide-react';
import { getApiError } from '../api/client';
import { goalsApi } from '../api/goals';
import type { SavingsGoal } from '../types';
import { displayCurrencyOptions } from '../utils/currency';
import { todayIsoDate } from '../utils/dates';
import type { SavingsPool } from '../utils/goals';
import { formatMoney } from '../utils/money';
import { ConfirmModal } from './ConfirmModal';
import { GoalProgress } from './GoalProgress';
import { PlanEditorDialog } from './PlanEditorDialog';
import { ThemedSelect } from './ThemedSelect';

interface GoalsProps {
    goals: SavingsGoal[];
    /** Null while a rate is missing. */
    pool: SavingsPool | null;
    displayCurrency: string;
    heldCurrencies: string[];
    hidden: boolean;
    onChange: (goals: SavingsGoal[]) => void;
}

interface Draft {
    goal: SavingsGoal | null;
    currency: string;
    name: string;
    amount: string;
    target: string;
}

/**
 * What money is for, separate from PiggyBanks, which record where it is. A goal belongs to no
 * PiggyBank or plan and never creates transactions.
 */
export const Goals = ({ goals, pool, displayCurrency, heldCurrencies, hidden, onChange }: GoalsProps) => {
    const [draft, setDraft] = useState<Draft | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<SavingsGoal | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const money = (value: number, currency: string) => (hidden ? '****' : formatMoney(value, currency));

    const startNew = () => {
        setError('');
        setDraft({ goal: null, currency: displayCurrency, name: '', amount: '', target: '' });
    };

    const startEdit = (goal: SavingsGoal) => {
        setError('');
        setDraft({
            goal,
            currency: goal.currency,
            name: goal.name,
            amount: String(goal.amount),
            target: goal.target != null ? String(goal.target) : '',
        });
    };

    const save = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!draft || busy) return;
        const payload = {
            name: draft.name,
            amount: Number(draft.amount || 0),
            target: draft.target.trim() ? Number(draft.target) : null,
            day: todayIsoDate(),
        };
        setBusy(true);
        setError('');
        try {
            if (draft.goal) {
                const updated = await goalsApi.update(draft.goal.id, payload);
                onChange(goals.map(item => (item.id === updated.id ? updated : item)));
            } else {
                onChange([...goals, await goalsApi.create({ ...payload, currency: draft.currency })]);
            }
            setDraft(null);
        } catch (err) {
            setError(getApiError(err, 'Could not save the goal.'));
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        if (!deleteTarget) return;
        const target = deleteTarget;
        setDeleteTarget(null);
        try {
            await goalsApi.remove(target.id);
            onChange(goals.filter(item => item.id !== target.id));
            setDraft(null);
        } catch (err) {
            setError(getApiError(err, 'Could not delete the goal.'));
        }
    };

    return (
        <section className="glass-panel goals-panel mb-8" aria-label="Goals">
            <div className="goals-header">
                <div>
                    <h2 className="text-xl font-bold">Goals</h2>
                    <p className="text-sm text-text-secondary">
                        What your savings are for, wherever the money is. Goals never add transactions.
                    </p>
                </div>
                <button type="button" className="btn btn-secondary" onClick={startNew}>
                    <Plus size={16} aria-hidden="true" /> New Goal
                </button>
            </div>

            <dl className="goals-summary">
                <div>
                    <dt>In all PiggyBanks</dt>
                    <dd>{pool ? money(pool.total, displayCurrency) : 'Rate needed'}</dd>
                </div>
                <div>
                    <dt>Set aside</dt>
                    <dd>{pool ? money(pool.setAside, displayCurrency) : 'Rate needed'}</dd>
                </div>
                <div>
                    <dt>Unassigned</dt>
                    <dd className={pool && pool.unassigned < 0 ? 'text-danger' : ''}>
                        {pool ? money(pool.unassigned, displayCurrency) : 'Rate needed'}
                    </dd>
                </div>
            </dl>

            {goals.length === 0 ? (
                <p className="text-muted goals-empty">No goals yet.</p>
            ) : (
                <ul className="goals-list">
                    {goals.map(goal => (
                        <li key={goal.id}>
                            <div className="goal-row">
                                <span className="goal-name">{goal.name}</span>
                                <span className="goal-amount">
                                    {money(goal.amount, goal.currency)}
                                    <button
                                        type="button"
                                        className="btn btn-secondary goal-edit"
                                        aria-label={`Edit ${goal.name}`}
                                        title={`Edit ${goal.name}`}
                                        onClick={() => startEdit(goal)}
                                    >
                                        <Pencil size={14} aria-hidden="true" />
                                    </button>
                                </span>
                            </div>
                            {goal.target != null && (
                                <GoalProgress saved={goal.amount} target={goal.target} currency={goal.currency} hidden={hidden} />
                            )}
                        </li>
                    ))}
                </ul>
            )}

            {draft && (
                <PlanEditorDialog
                    title={draft.goal ? `Edit ${draft.goal.name}` : 'New Goal'}
                    snapshot={JSON.stringify([draft.currency, draft.name, draft.amount, draft.target])}
                    busy={busy}
                    error={error}
                    formId="goal-form"
                    submitLabel={busy ? 'Saving...' : 'Save'}
                    submitDisabled={busy}
                    onClose={() => setDraft(null)}
                    compact
                    summary={draft.goal && (
                        <button
                            type="button"
                            className="btn btn-secondary goal-delete"
                            disabled={busy}
                            onClick={() => setDeleteTarget(draft.goal)}
                        >
                            Delete
                        </button>
                    )}
                >
                    <form id="goal-form" className="goal-form" onSubmit={save}>
                        <div className="planning-field">
                            <label htmlFor="goal-name" className="text-sm">Name</label>
                            <input
                                id="goal-name"
                                className="input-field"
                                value={draft.name}
                                maxLength={100}
                                placeholder="Savings goal"
                                required
                                onChange={event => setDraft({ ...draft, name: event.target.value })}
                            />
                        </div>
                        <div className="planning-field">
                            <label htmlFor="goal-currency" className="text-sm">Currency</label>
                            <ThemedSelect
                                id="goal-currency"
                                value={draft.currency}
                                disabled={draft.goal !== null}
                                options={displayCurrencyOptions(heldCurrencies, draft.currency)}
                                onChange={currency => setDraft({ ...draft, currency })}
                            />
                        </div>
                        <div className="planning-field">
                            <label htmlFor="goal-amount" className="text-sm">Saved now ({draft.currency})</label>
                            <input
                                id="goal-amount"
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
                            <label htmlFor="goal-target" className="text-sm">Amount to reach ({draft.currency})</label>
                            <input
                                id="goal-target"
                                type="number"
                                min="0.01"
                                step="0.01"
                                className="input-field"
                                value={draft.target}
                                placeholder="15000"
                                required
                                onChange={event => setDraft({ ...draft, target: event.target.value })}
                            />
                        </div>
                        <p className="text-sm text-muted">
                            {draft.goal
                                ? 'Enter the total saved now, not the difference. The change is recorded today.'
                                : 'The starting amount is money you already have.'}
                        </p>
                    </form>
                </PlanEditorDialog>
            )}

            {/* Outside the panel, whose blur would trap a fixed overlay inside it. */}
            {createPortal(
                <ConfirmModal
                    isOpen={deleteTarget !== null}
                    title="Delete Goal"
                    message={deleteTarget ? `Delete "${deleteTarget.name}"? Its money stays in your PiggyBanks as unassigned.` : ''}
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
