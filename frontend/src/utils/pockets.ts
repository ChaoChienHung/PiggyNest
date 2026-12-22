import type { CurrencyRate } from '../api/rates';
import type { PiggyBank, SavingsPocket } from '../types';
import { convertAmount } from './currency.ts';
import type { LedgerEntry } from './ledgerAnalytics.ts';

/** A pocket adjustment in the display currency; plan targets that follow pockets count these. */
export interface PocketChangeEntry {
    pocketId: number;
    day: string;
    amount: number;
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
        return converted ? [{ pocketId: pocket.id, day: change.day, amount: converted.amount }] : [];
    }));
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
