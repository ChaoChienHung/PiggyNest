import { recurringApi, type EntrySize } from '../api/recurring';
import { transactionsApi } from '../api/transactions';
import type { RecurrenceFrequency } from '../types';
import { anchorInPeriod, periodStart, repeatDayFrom, type RepeatDay } from './recurrence';

/** What happens when a run is due: posted, staged for the owner, or staged without a date. */
export type WhenDue = 'post' | 'confirm' | 'varies';

/** The schedule part of an add form, as typed. */
export interface RecurringDraft {
    frequency: RecurrenceFrequency;
    interval: string;
    /** null follows the entry's own date. */
    day: RepeatDay | null;
    whenDue: WhenDue;
    /** End date as typed, in the user's date format. */
    end: string;
    /** Days ahead to be notified; null for no reminder. */
    remindDays: number | null;
}

export const newRecurringDraft = (): RecurringDraft =>
    ({ frequency: 'monthly', interval: '1', day: null, whenDue: 'post', end: '', remindDays: null });

export const draftInterval = (draft: RecurringDraft) =>
    Math.min(365, Math.max(1, Math.trunc(Number(draft.interval)) || 1));

/** The run this entry stands for, in the entry's own month, week, or year. */
export const firstRunOf = (draft: RecurringDraft, entryDate: string) => draft.whenDue === 'varies'
    ? periodStart(entryDate, draft.frequency)
    : anchorInPeriod(entryDate, draft.frequency, draft.day ?? repeatDayFrom(entryDate));

/**
 * Starts a schedule from an add form. The entry itself is posted as the first run, except in
 * another currency, where every run waits in Pending for the amount the bank charged.
 */
export const addRecurringEntry = async ({ bankId, size, currency, type, category, description, date, end, draft }: {
    bankId: number; size: EntrySize;
    /** Only when it differs from the PiggyBank's. */
    currency?: string;
    type: string; category: string; description: string; date: string; end: string | null; draft: RecurringDraft;
}) => {
    const schedule = {
        piggy_bank_id: bankId, ...size, type,
        category: category || null, description: description || null,
        frequency: draft.frequency, interval: draftInterval(draft),
        start_date: firstRunOf(draft, date), end_date: end,
        requires_confirmation: !!currency || draft.whenDue !== 'post',
        flexible_date: draft.whenDue === 'varies',
        remind_days: draft.remindDays,
    };
    if (currency) return recurringApi.create({ ...schedule, currency });
    const entry = await transactionsApi.create(bankId, size, type, description, category, `${date}T00:00:00`);
    try {
        return await recurringApi.create({ ...schedule, initial_transaction_id: entry.id });
    } catch (err) {
        // Without its schedule the entry would be added again on the next try.
        await transactionsApi.delete(entry.id).catch(() => undefined);
        throw err;
    }
};
