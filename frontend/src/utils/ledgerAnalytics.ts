import type { CurrencyRate } from '../api/rates';
import type { PiggyBank, Transaction } from '../types';
import { convertAmount } from './currency.ts';
import { isoDatePart } from './dates.ts';

export interface LedgerEntry {
    bank: PiggyBank;
    transaction: Transaction;
}

export interface ConvertedEntry extends LedgerEntry {
    amount: number;
    day: string;
}

export const convertLedger = (
    entries: LedgerEntry[], displayCurrency: string, rates: CurrencyRate[],
) => {
    const missing = new Set<string>();
    const converted: ConvertedEntry[] = [];
    for (const entry of entries) {
        const result = convertAmount(entry.transaction.amount, entry.bank.currency, displayCurrency, rates);
        if (!result) {
            missing.add(entry.bank.currency);
            continue;
        }
        converted.push({ ...entry, amount: result.amount, day: isoDatePart(entry.transaction.date) });
    }
    return { converted, missing: [...missing].sort() };
};

export const periodKey = (day: string, period: 'day' | 'month' | 'year') =>
    period === 'day' ? day : period === 'month' ? day.slice(0, 7) : day.slice(0, 4);

/** Income or spending: not a PiggyBank transfer, and not in a category the user left out of totals. */
export const isMoneyFlow = (entry: LedgerEntry) =>
    entry.transaction.type !== 'transfer' && entry.transaction.counts_in_totals !== false;

/** Which transactions an analytics view includes: all, only those posted by a recurring schedule, or only one-time entries. */
export type RecurringScope = 'all' | 'recurring' | 'one-time';

export const isRecurringEntry = (entry: LedgerEntry) => entry.transaction.recurring_rule_id != null;

export const matchesRecurringScope = (entry: LedgerEntry, scope: RecurringScope) =>
    scope === 'all' || (scope === 'recurring') === isRecurringEntry(entry);

/** The selected banks' balance before a date range, and flow within it. */
export const summarizePeriods = (
    entries: ConvertedEntry[], period: 'day' | 'month' | 'year',
    from: string | null, to: string | null, categories: string[] = [],
    scope: RecurringScope = 'all',
) => {
    let openingBalance = 0;
    const rows = new Map<string, {
        period: string; income: number; expense: number; net: number; balance: number;
        transactionCount: number; incomeCount: number; expenseCount: number; netCount: number;
        recurringIncome: number; recurringExpense: number;
        categoryExpenses: Record<string, number>;
    }>();
    const ordered = [...entries].sort((a, b) => a.day.localeCompare(b.day) || a.transaction.id - b.transaction.id);
    for (const entry of ordered) {
        if (from && entry.day < from) {
            openingBalance += entry.amount;
            continue;
        }
        if (to && entry.day > to) continue;
        if (categories.length && !categories.includes(entry.transaction.category || '')) continue;
        if (!matchesRecurringScope(entry, scope)) continue;
        const key = periodKey(entry.day, period);
        const row = rows.get(key) ?? {
            period: key, income: 0, expense: 0, net: 0, balance: 0,
            transactionCount: 0, incomeCount: 0, expenseCount: 0, netCount: 0,
            recurringIncome: 0, recurringExpense: 0, categoryExpenses: {},
        };
        row.net += entry.amount;
        row.netCount += 1;
        if (isMoneyFlow(entry)) {
            row.transactionCount += 1;
            const recurring = isRecurringEntry(entry);
            if (entry.amount >= 0) {
                row.income += entry.amount;
                row.incomeCount += 1;
                if (recurring) row.recurringIncome += entry.amount;
            }
            else {
                row.expense -= entry.amount;
                row.expenseCount += 1;
                if (recurring) row.recurringExpense -= entry.amount;
                const category = entry.transaction.category || 'Uncategorized';
                row.categoryExpenses[category] = (row.categoryExpenses[category] || 0) - entry.amount;
            }
        }
        rows.set(key, row);
    }
    let running = openingBalance;
    const periods = [...rows.values()].sort((a, b) => a.period.localeCompare(b.period));
    for (const row of periods) {
        running += row.net;
        row.balance = running;
    }
    return { openingBalance, periods };
};

export interface RecurringRuleSummary {
    ruleId: number;
    count: number;
    income: number;
    expense: number;
    net: number;
    lastDay: string;
    /** Sum of the charged foreign amounts when every entry of the schedule has one in the same currency. */
    originalNet: number | null;
    originalCurrency: string | null;
}

/**
 * Totals per recurring schedule for the entries a view shows (same date range and categories as `summarizePeriods`).
 * PiggyBank transfers and categories left out of totals are skipped, like income and spending.
 */
export const summarizeRecurringRules = (
    entries: ConvertedEntry[], from: string | null, to: string | null, categories: string[] = [],
): RecurringRuleSummary[] => {
    const rules = new Map<number, RecurringRuleSummary>();
    for (const entry of entries) {
        const ruleId = entry.transaction.recurring_rule_id;
        if (ruleId == null || !isMoneyFlow(entry)) continue;
        if ((from && entry.day < from) || (to && entry.day > to)) continue;
        if (categories.length && !categories.includes(entry.transaction.category || '')) continue;
        const tx = entry.transaction;
        const isFirst = !rules.has(ruleId);
        const row = rules.get(ruleId) ?? {
            ruleId, count: 0, income: 0, expense: 0, net: 0, lastDay: entry.day,
            originalNet: 0, originalCurrency: tx.original_currency ?? null,
        };
        if (tx.original_amount != null && tx.original_currency && (isFirst || row.originalCurrency === tx.original_currency)) {
            row.originalNet = (row.originalNet ?? 0) + tx.original_amount;
        } else {
            row.originalNet = null;
            row.originalCurrency = null;
        }
        row.count += 1;
        row.net += entry.amount;
        if (entry.amount >= 0) row.income += entry.amount;
        else row.expense -= entry.amount;
        if (entry.day > row.lastDay) row.lastDay = entry.day;
        rules.set(ruleId, row);
    }
    return [...rules.values()].sort((a, b) => (b.expense + b.income) - (a.expense + a.income) || a.ruleId - b.ruleId);
};
