import type { CurrencyRate } from '../api/rates';
import type { PiggyBank, SavingsPocket } from '../types';
import { convertAmount } from './currency.ts';
import type { LedgerEntry } from './ledgerAnalytics.ts';

/** A pocket adjustment in the display currency; plan targets that follow pockets count these. */
export interface PocketChangeEntry {
    pocketId: number;
    piggyBankId: number;
    day: string;
    amount: number;
}

/** What a pocket still lacks today, in the display currency; plans stop asking once it is 0. */
export interface PocketRoom {
    pocketId: number;
    missing: number;
}

export interface PocketBank {
    bank: PiggyBank;
    balance: number;
    pockets: SavingsPocket[];
    /** Balance no pocket claims; negative when more is set aside than the PiggyBank holds. */
    unassigned: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export const convertPocketChanges = (
    pockets: SavingsPocket[], banks: PiggyBank[], displayCurrency: string, rates: CurrencyRate[],
): PocketChangeEntry[] => {
    const currencies = new Map(banks.map(bank => [bank.id, bank.currency]));
    return pockets.flatMap(pocket => pocket.changes.flatMap(change => {
        const currency = currencies.get(pocket.piggy_bank_id);
        const converted = currency ? convertAmount(change.amount, currency, displayCurrency, rates) : null;
        return converted ? [{ pocketId: pocket.id, piggyBankId: pocket.piggy_bank_id, day: change.day, amount: converted.amount }] : [];
    }));
};

export const convertPocketRooms = (
    pockets: SavingsPocket[], banks: PiggyBank[], displayCurrency: string, rates: CurrencyRate[],
): PocketRoom[] => {
    const currencies = new Map(banks.map(bank => [bank.id, bank.currency]));
    return pockets.flatMap(pocket => {
        const currency = currencies.get(pocket.piggy_bank_id);
        if (pocket.goal == null || !currency) return [];
        const converted = convertAmount(pocket.goal - pocket.amount, currency, displayCurrency, rates);
        return converted ? [{ pocketId: pocket.id, missing: converted.amount }] : [];
    });
};

/** PiggyBanks that have pockets, each in its own currency so the numbers match the real account. */
export const summarizePocketBanks = (
    pockets: SavingsPocket[], banks: PiggyBank[], entries: LedgerEntry[],
): PocketBank[] => banks.flatMap(bank => {
    const own = pockets.filter(pocket => pocket.piggy_bank_id === bank.id);
    if (own.length === 0) return [];
    const balance = round2(bankBalance(bank.id, entries));
    return [{ bank, balance, pockets: own, unassigned: round2(balance - own.reduce((sum, pocket) => sum + pocket.amount, 0)) }];
});

export const bankBalance = (bankId: number, entries: LedgerEntry[]) =>
    entries.reduce((sum, entry) => (entry.bank.id === bankId ? sum + entry.transaction.amount : sum), 0);

/** A pocket the viewed plan does not fill; its money stays set aside whichever plan is enabled. */
export interface KeptPocket {
    pocket: SavingsPocket;
    bank: PiggyBank;
    /** `used`: the PiggyBank holds less than its pockets; `below`: under the goal; `kept`: intact. */
    status: 'used' | 'below' | 'kept';
}

export const keptPockets = (summaries: PocketBank[], plannedPocketIds: number[]): KeptPocket[] =>
    summaries.flatMap(({ bank, pockets, unassigned }) => pockets
        .filter(pocket => pocket.amount > 0 && !plannedPocketIds.includes(pocket.id))
        .map(pocket => ({
            pocket,
            bank,
            status: unassigned < 0 ? 'used' as const
                : pocket.goal != null && pocket.amount < pocket.goal ? 'below' as const : 'kept' as const,
        })));

/** Whether the pocket once held its goal and has since dropped below it. */
export const needsRefill = (pocket: SavingsPocket) => {
    const { goal } = pocket;
    if (goal == null || pocket.amount >= goal) return false;
    // Walk back from today's amount: undoing each change gives what the pocket held before it.
    let held = pocket.amount;
    return [...pocket.changes].sort((a, b) => b.day.localeCompare(a.day)).some(change => {
        held = round2(held - change.amount);
        return held >= goal;
    });
};

interface TargetLinks {
    piggyBankIds: number[];
    pocketIds: number[];
}

/** Whether two targets would count the same money. Different pockets of one PiggyBank do not. */
export const targetsOverlap = (a: TargetLinks, b: TargetLinks, pockets: SavingsPocket[]) => {
    const bankOf = new Map(pockets.map(pocket => [pocket.id, pocket.piggy_bank_id]));
    const insideWhole = (inner: TargetLinks, whole: TargetLinks) =>
        inner.pocketIds.some(id => whole.piggyBankIds.includes(bankOf.get(id) ?? -1));
    return a.piggyBankIds.some(id => b.piggyBankIds.includes(id))
        || a.pocketIds.some(id => b.pocketIds.includes(id))
        || insideWhole(a, b)
        || insideWhole(b, a);
};
