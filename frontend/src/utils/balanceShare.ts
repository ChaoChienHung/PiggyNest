/** Highest precision and largest share the backend accepts (`backend/app/domain/balance_share.py`). */
const PERCENT_DECIMALS = 6;
const MAX_PERCENT = 100;

/** Unit value for "percentage of the PiggyBank's balance" beside the currencies. */
export const BALANCE_PERCENT = '%';
export const BALANCE_PERCENT_LABEL = '% of balance';

/** `1.5` → 1500000 millionths of a percent, or null when the backend would refuse it. */
export const percentToMicros = (value: string): number | null => {
    const match = /^(\d*)(?:\.(\d*))?$/.exec(value.trim());
    if (!match || !(match[1] || match[2]) || (match[2] ?? '').length > PERCENT_DECIMALS) return null;
    const micros = Number(`${match[1] || '0'}${(match[2] ?? '').padEnd(PERCENT_DECIMALS, '0')}`);
    return micros > 0 && micros <= MAX_PERCENT * 10 ** PERCENT_DECIMALS ? micros : null;
};

/** Preview of the backend's share: unsigned, half a cent rounded up, nothing at or below zero. */
export const shareOfBalance = (balanceMinor: number, percentMicros: number): number => {
    if (balanceMinor <= 0) return 0;
    const whole = 100n * 10n ** BigInt(PERCENT_DECIMALS);
    return Number((BigInt(balanceMinor) * BigInt(percentMicros) + whole / 2n) / whole);
};

/** Settled balance in minor units at the end of `day` (YYYY-MM-DD). */
export const balanceOn = (entries: { date: string; amount: number }[], day: string): number =>
    entries.reduce((sum, entry) => (entry.date.slice(0, 10) <= day ? sum + Math.round(entry.amount * 100) : sum), 0);
