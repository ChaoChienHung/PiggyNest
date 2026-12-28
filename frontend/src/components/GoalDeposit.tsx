import { useState } from 'react';
import { getApiError } from '../api/client';
import { goalsApi } from '../api/goals';
import type { SavingsGoal } from '../types';
import { todayIsoDate } from '../utils/dates';

interface GoalDepositProps {
    goal: SavingsGoal;
    /** What the plan still asks for this cycle, in the goal's currency. */
    suggested: number;
    onSaved: (goal: SavingsGoal) => void;
}

/** Records what was really set aside this cycle; the plan only suggests the amount. */
export const GoalDeposit = ({ goal, suggested, onSaved }: GoalDepositProps) => {
    const [value, setValue] = useState(String(suggested));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const add = async (event: React.FormEvent) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError('');
        try {
            onSaved(await goalsApi.update(goal.id, {
                name: goal.name,
                amount: Math.round((goal.amount + Number(value)) * 100) / 100,
                target: goal.target,
                day: todayIsoDate(),
            }));
        } catch (err) {
            setError(getApiError(err, 'Could not add the money.'));
            setBusy(false);
        }
    };

    return (
        <form className="goal-deposit" onSubmit={add}>
            <label htmlFor={`goal-deposit-${goal.id}`} className="text-xs text-muted">
                Set aside this cycle ({goal.currency})
            </label>
            <div className="goal-deposit-row">
                <input
                    id={`goal-deposit-${goal.id}`}
                    type="number"
                    min="0.01"
                    step="0.01"
                    className="input-field"
                    value={value}
                    required
                    onChange={event => setValue(event.target.value)}
                />
                <button type="submit" className="btn btn-primary" disabled={busy} aria-label={`Add to ${goal.name}`}>
                    {busy ? 'Adding...' : 'Add'}
                </button>
            </div>
            {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        </form>
    );
};
