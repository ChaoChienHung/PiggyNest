import { formatMoney } from '../utils/money';

interface GoalProgressProps {
    saved: number;
    target: number;
    currency: string;
    hidden?: boolean;
}

/** How far a goal is from the total it should hold. */
export const GoalProgress = ({ saved, target, currency, hidden = false }: GoalProgressProps) => {
    const money = (value: number) => (hidden ? '****' : formatMoney(value, currency));
    const reached = saved >= target;
    return (
        <div className="goal-progress">
            <div className="planning-progress-track" aria-hidden="true">
                <div
                    className={`planning-progress-fill ${reached ? 'is-met' : 'is-pending'}`}
                    style={{ width: `${Math.min(100, Math.max(0, (saved / target) * 100))}%` }}
                />
            </div>
            <span className="text-sm text-muted">
                {reached ? `${money(target)} reached` : `${money(target - saved)} to go of ${money(target)}`}
            </span>
        </div>
    );
};
