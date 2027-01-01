import type { PendingTransaction, RecurringRule } from '../types';

export interface UpcomingItem {
    key: string;
    label: string;
    account: string;
    amount: number;
    currency: string;
    day: string;
    /** Days from today; negative when the day has passed. */
    days: number;
    source: 'pending' | 'recurring';
}

const dayNumber = (iso: string) => {
    const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
    return Date.UTC(year, month - 1, day) / 86_400_000;
};

export const daysUntil = (iso: string, today: string) => dayNumber(iso) - dayNumber(today);

export const dueLabel = (days: number) => {
    if (days < 0) return days === -1 ? '1 day overdue' : `${-days} days overdue`;
    if (days === 0) return 'Today';
    return days === 1 ? 'Tomorrow' : `In ${days} days`;
};

/**
 * Overdue Pending entries, and everything dated within `horizon` days, earliest first.
 * Entries without a date are left out: nothing says when they are due.
 */
export const upcomingItems = (pending: PendingTransaction[], rules: RecurringRule[], today: string, horizon = 7): UpcomingItem[] => {
    const items: UpcomingItem[] = [];
    for (const item of pending) {
        if (!item.expected_date) continue;
        const foreign = item.original_amount != null && !!item.original_currency;
        items.push({
            key: `pending-${item.id}`, label: item.description || item.category || item.type,
            account: item.piggy_bank_name ?? '', source: 'pending',
            amount: foreign ? item.original_amount! : item.amount,
            currency: foreign ? item.original_currency! : item.piggy_bank_currency ?? 'USD',
            day: item.expected_date.slice(0, 10), days: daysUntil(item.expected_date, today),
        });
    }
    for (const rule of rules) {
        if (rule.status !== 'active' || (rule.end_date && rule.next_run_date > rule.end_date)) continue;
        items.push({
            key: `recurring-${rule.id}`, label: rule.description || rule.category || rule.type,
            account: rule.accounts.map(account => account.piggy_bank_name).filter(Boolean).join(', '), source: 'recurring',
            amount: rule.amount, currency: rule.currency,
            day: rule.next_run_date.slice(0, 10), days: daysUntil(rule.next_run_date, today),
        });
    }
    return items.filter(item => item.days <= horizon).sort((a, b) => a.days - b.days || a.label.localeCompare(b.label));
};
