import { apiClient } from './client';
import type { RecurrenceFrequency, RecurrenceStatus, RecurringRule } from '../types';

/** Either a signed amount or a signed percentage of the PiggyBank's settled balance. */
export type EntrySize = { amount: number } | { balance_percent: number };

export type RecurringPlanPayload = EntrySize & {
    /** Omitted means the first PiggyBank's currency; a different one stages runs in the Pending Cart. */
    currency?: string;
    /** A percentage schedule names its one PiggyBank without an amount. */
    accounts?: { piggy_bank_id: number; amount?: number }[];
    type: string;
    category?: string | null;
    description?: string | null;
    frequency: RecurrenceFrequency;
    interval: number;
    end_date?: string | null;
    requires_confirmation?: boolean;
    flexible_date?: boolean;
    /** null for no reminder. */
    remind_days?: number | null;
};

export const recurringApi = {
    list: async (): Promise<RecurringRule[]> => {
        const res = await apiClient.get('/recurring');
        return res.data;
    },
    /** Name either one `piggy_bank_id` for the whole amount or `accounts` that split it. */
    create: async (payload: RecurringPlanPayload & {
        piggy_bank_id?: number;
        start_date: string;
        initial_transaction_id?: number;
    }): Promise<RecurringRule> => {
        const res = await apiClient.post('/recurring', payload);
        return res.data;
    },
    /** Changes future runs only. */
    update: async (
        id: number,
        payload: Partial<RecurringPlanPayload> & { next_run_date?: string; status?: RecurrenceStatus },
    ): Promise<RecurringRule> => {
        const res = await apiClient.put(`/recurring/${id}`, payload);
        return res.data;
    },
    /** Records one extra run dated today; the schedule keeps its dates. */
    runNow: async (id: number): Promise<RecurringRule> => {
        const res = await apiClient.post(`/recurring/${id}/run-now`);
        return res.data;
    },
    runDue: async (asOf?: string): Promise<{ posted_count: number; transaction_ids: number[] }> => {
        const res = await apiClient.post('/recurring/run-due', asOf ? { as_of: asOf } : {});
        return res.data;
    },
    delete: async (id: number): Promise<void> => {
        await apiClient.delete(`/recurring/${id}`);
    },
};
