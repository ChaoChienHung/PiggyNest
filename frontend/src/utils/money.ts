export const getCurrencySymbol = (currency: string) => {
    switch (currency) {
        case 'USD': return '$';
        case 'EUR': return '€';
        case 'GBP': return '£';
        case 'JPY': return '¥';
        case 'NTD': return 'NT$';
        case 'SGD': return 'S$';
        default: return currency + ' ';
    }
};

/**
 * Formats an amount with its sign before the currency symbol, e.g. -S$6.42.
 * `showPlus` adds a leading + to positive amounts, as transaction rows do.
 */
export const formatMoney = (amount: number, currency: string, showPlus = false) => {
    const sign = amount < 0 ? '-' : showPlus && amount > 0 ? '+' : '';
    return `${sign}${getCurrencySymbol(currency)}${Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/**
 * Rate implied by a confirmed cross-currency entry, quoted so the number is at least 1,
 * e.g. S$41.50 for NT$1,000 → "1 SGD = 24.0964 NTD".
 */
export const impliedRateLabel = (amount: number, originalAmount: number, currency: string, originalCurrency: string) => {
    const a = Math.abs(amount);
    const o = Math.abs(originalAmount);
    if (!a || !o) return '';
    const [rate, base, quote] = o >= a ? [o / a, currency, originalCurrency] : [a / o, originalCurrency, currency];
    return `1 ${base} = ${Number(rate.toFixed(4))} ${quote}`;
};
