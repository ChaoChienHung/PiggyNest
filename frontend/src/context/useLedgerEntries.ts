import { useEffect, useState } from 'react';
import { CATEGORY_TOTALS_CHANGED } from '../api/categories';
import { piggybanksApi } from '../api/piggybanks';
import { transactionsApi } from '../api/transactions';
import type { PiggyBank, Transaction } from '../types';
import type { LedgerEntry } from '../utils/ledgerAnalytics';

export interface LedgerEntriesState {
    banks: PiggyBank[];
    entries: LedgerEntry[];
    loading: boolean;
    error: string;
}

export const useLedgerEntries = (bankId?: number, enabled = true): LedgerEntriesState => {
    const requestKey = enabled ? String(bankId ?? 'all') : null;
    const [banks, setBanks] = useState<PiggyBank[]>([]);
    const [entries, setEntries] = useState<LedgerEntry[]>([]);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const [error, setError] = useState('');
    const [revision, setRevision] = useState(0);

    useEffect(() => {
        const reload = () => setRevision(current => current + 1);
        window.addEventListener(CATEGORY_TOTALS_CHANGED, reload);
        return () => window.removeEventListener(CATEGORY_TOTALS_CHANGED, reload);
    }, []);

    useEffect(() => {
        if (!requestKey) return;
        let active = true;
        piggybanksApi.list().then(async (loaded: PiggyBank[]) => {
            const targetBanks = bankId !== undefined
                ? loaded.filter(bank => bank.id === bankId)
                : loaded;
            const transactions = await Promise.all(targetBanks.map(bank => transactionsApi.list(bank.id)));
            if (active) {
                setBanks(targetBanks);
                setEntries(targetBanks.flatMap((bank, index) => (transactions[index] as Transaction[]).map(transaction => ({ bank, transaction }))));
                setError('');
            }
        }).catch(err => {
            console.error('Could not load analytics ledger', err);
            if (active) setError('Could not load analytics.');
        }).finally(() => {
            if (active) setLoadedKey(requestKey);
        });
        return () => { active = false; };
    }, [bankId, requestKey, revision]);

    const loading = requestKey !== null && loadedKey !== requestKey;
    return { banks, entries, loading, error };
};
