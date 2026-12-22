import type { CurrencyRate } from '../api/rates';
import type { SavingsGoal } from '../types';
import { convertAmount } from './currency.ts';

/** An adjustment of a goal's saved amount, in the display currency. */
export interface GoalChangeEntry {
    goalId: number;
    day: string;
    amount: number;
}

/** What a goal still lacks today, in the display currency (negative when it holds more than its target). */
export interface GoalRoom {
    goalId: number;
    missing: number;
}

export interface Holding {
    currency: string;
    amount: number;
}

/** All PiggyBanks together against all goals, in the display currency. */
export interface SavingsPool {
    total: number;
    setAside: number;
    /** Money no goal claims; negative when goals hold more than there is. */
    unassigned: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export const convertGoalChanges = (goals: SavingsGoal[], displayCurrency: string, rates: CurrencyRate[]): GoalChangeEntry[] =>
    goals.flatMap(goal => goal.changes.flatMap(change => {
        const converted = convertAmount(change.amount, goal.currency, displayCurrency, rates);
        return converted ? [{ goalId: goal.id, day: change.day, amount: converted.amount }] : [];
    }));

export const convertGoalRooms = (goals: SavingsGoal[], displayCurrency: string, rates: CurrencyRate[]): GoalRoom[] =>
    goals.flatMap(goal => {
        if (goal.target == null) return [];
        const converted = convertAmount(goal.target - goal.amount, goal.currency, displayCurrency, rates);
        return converted ? [{ goalId: goal.id, missing: converted.amount }] : [];
    });

/**
 * Goals belong to no PiggyBank, so they are only ever compared with everything the user has.
 * Null when a rate is missing: a partial total would look like missing money.
 */
export const savingsPool = (
    holdings: Holding[], goals: SavingsGoal[], displayCurrency: string, rates: CurrencyRate[],
): SavingsPool | null => {
    const sum = (items: Holding[]) => items.reduce<number | null>((total, item) => {
        const converted = convertAmount(item.amount, item.currency, displayCurrency, rates);
        return total === null || !converted ? null : total + converted.amount;
    }, 0);
    const total = sum(holdings);
    const setAside = sum(goals);
    if (total === null || setAside === null) return null;
    return { total: round2(total), setAside: round2(setAside), unassigned: round2(total - setAside) };
};
