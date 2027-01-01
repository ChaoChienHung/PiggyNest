import assert from 'node:assert/strict';
import { convertAmount } from '../src/utils/currency.ts';
import { impliedRateLabel } from '../src/utils/money.ts';
import { convertLedger, summarizePeriods, summarizeRecurringRules } from '../src/utils/ledgerAnalytics.ts';

const rates = [
    { currency: 'SGD', rate_to_ntd: 24, source: 'manual', updated_at: '2026-01-01', web_rate_to_ntd: null },
    { currency: 'USD', rate_to_ntd: 30, source: 'manual', updated_at: '2026-01-01', web_rate_to_ntd: null },
];
assert.equal(convertAmount(10, 'SGD', 'USD', rates).amount, 8);
assert.equal(convertAmount(10, 'SGD', 'NTD', rates).amount, 240);
assert.equal(convertAmount(10, 'EUR', 'NTD', rates), null);

const bank = { id: 1, currency: 'SGD' };
const entry = (id, amount, type, date) => ({ bank, transaction: {
    id, amount, type, date, category: 'Food', piggy_bank_id: 1,
} });
const ledger = [
    entry(1, 100, 'income', '2026-12-31T12:00:00'),
    entry(2, -20, 'expense', '2027-01-01T12:00:00'),
    entry(3, -5, 'transfer_out', '2027-01-02T12:00:00'),
    entry(4, -30, 'transfer', '2027-01-02T12:00:00'),
    entry(5, 30, 'transfer', '2027-01-02T12:00:00'),
];
const converted = convertLedger(ledger, 'NTD', rates);
assert.deepEqual(converted.missing, []);
const daily = summarizePeriods(converted.converted, 'day', null, null).periods;
assert.deepEqual(daily.map(row => row.period), ['2026-12-31', '2027-01-01', '2027-01-02']);
assert.equal(daily[0].balance, 2400);
assert.equal(daily[1].balance, 1920);
assert.equal(daily[2].balance, 1800);
assert.equal(daily[2].expense, 120);

const monthly = summarizePeriods(converted.converted, 'month', null, null).periods;
assert.deepEqual(monthly.map(row => row.period), ['2026-12', '2027-01']);
assert.equal(monthly[0].income, 2400);
assert.equal(monthly[1].expense, 600);
assert.equal(monthly[1].net, -600);
assert.equal(monthly[1].expenseCount, 2);
assert.equal(monthly[1].netCount, 4);
assert.equal(monthly[1].balance, 1800);

const yearly = summarizePeriods(converted.converted, 'year', null, null).periods;
assert.deepEqual(yearly.map(row => row.period), ['2026', '2027']);
assert.equal(yearly[0].balance, 2400);
assert.equal(yearly[1].expense, 600);
assert.equal(yearly[1].balance, 1800);

// Recurring scope: All / Recurring / One-time filter the same entries the charts and reports use.
const sgd = { id: 2, currency: 'SGD' };
const rec = (id, amount, type, date, ruleId, category = 'Bills') => ({ bank: sgd, transaction: {
    id, amount, type, date, category, piggy_bank_id: 2, recurring_rule_id: ruleId,
} });
const recurringLedger = convertLedger([
    rec(10, 3000, 'income', '2027-02-01T09:00:00', 7, 'Salary'),
    rec(11, -50, 'expense', '2027-02-03T09:00:00', 8),
    rec(12, -20, 'expense', '2027-02-10T09:00:00', null, 'Food'),
    rec(13, -50, 'expense', '2027-03-03T09:00:00', 8),
    rec(14, -100, 'transfer', '2027-03-05T09:00:00', null, 'Transfer'),
], 'SGD', rates).converted;
const allMonths = summarizePeriods(recurringLedger, 'month', null, null).periods;
assert.equal(allMonths[0].expense, 70);
assert.equal(allMonths[0].recurringExpense, 50);
assert.equal(allMonths[0].recurringIncome, 3000);
const recurringMonths = summarizePeriods(recurringLedger, 'month', null, null, [], 'recurring').periods;
assert.deepEqual(recurringMonths.map(row => [row.period, row.income, row.expense, row.balance]),
    [['2027-02', 3000, 50, 2950], ['2027-03', 0, 50, 2900]]);
const oneTimeMonths = summarizePeriods(recurringLedger, 'month', null, null, [], 'one-time').periods;
assert.deepEqual(oneTimeMonths.map(row => [row.period, row.expense, row.recurringExpense, row.net]),
    [['2027-02', 20, 0, -20], ['2027-03', 0, 0, -100]]);
const ruleRows = summarizeRecurringRules(recurringLedger, '2027-02-02', null);
assert.deepEqual(ruleRows, [{ ruleId: 8, count: 2, income: 0, expense: 100, net: -100, lastDay: '2027-03-03', originalNet: null, originalCurrency: null }]);
assert.deepEqual(summarizeRecurringRules(recurringLedger, null, null, ['Salary']).map(row => row.ruleId), [7]);

// Cross-currency schedule: the report can show what was charged in the original currency.
const fxLedger = convertLedger([
    { bank: sgd, transaction: { id: 20, amount: -41.5, type: 'expense', date: '2027-02-05T00:00:00', category: 'Insurance',
        piggy_bank_id: 2, recurring_rule_id: 9, original_amount: -1000, original_currency: 'NTD' } },
    { bank: sgd, transaction: { id: 21, amount: -42.1, type: 'expense', date: '2027-03-05T00:00:00', category: 'Insurance',
        piggy_bank_id: 2, recurring_rule_id: 9, original_amount: -1000, original_currency: 'NTD' } },
    rec(22, -15, 'expense', '2027-03-06T00:00:00', 10),
], 'SGD', rates).converted;
const fxRows = summarizeRecurringRules(fxLedger, null, null);
const insurance = fxRows.find(row => row.ruleId === 9);
assert.equal(Math.round(insurance.net * 100) / 100, -83.6);
assert.deepEqual([insurance.originalNet, insurance.originalCurrency], [-2000, 'NTD']);
const plain = fxRows.find(row => row.ruleId === 10);
assert.deepEqual([plain.originalNet, plain.originalCurrency], [null, null]);
assert.equal(impliedRateLabel(-41.5, -1000, 'SGD', 'NTD'), '1 SGD = 24.0964 NTD');
assert.equal(impliedRateLabel(30, 1000, 'NTD', 'JPY'), '1 NTD = 33.3333 JPY');
console.log('Ledger conversion and transfer, recurring-scope checks passed');

// A category left out of totals changes the balance and net, but not income, spending, or categories.
const heldEntry = (id, amount, counts) => ({ bank: sgd, transaction: {
    id, amount, type: amount > 0 ? 'transfer_in' : 'transfer_out', date: '2027-04-01T09:00:00',
    category: counts ? 'Food' : 'Held', piggy_bank_id: 2, counts_in_totals: counts, recurring_rule_id: 9,
} });
const heldLedger = convertLedger([heldEntry(20, 100, false), heldEntry(21, -30, false), heldEntry(22, -5, true)], 'SGD', rates).converted;
const [heldRow] = summarizePeriods(heldLedger, 'month', null, null).periods;
assert.deepEqual([heldRow.income, heldRow.expense, heldRow.net, heldRow.balance], [0, 5, 65, 65]);
assert.deepEqual(heldRow.categoryExpenses, { Food: 5 });
assert.equal(summarizeRecurringRules(heldLedger, null, null)[0].count, 1);
