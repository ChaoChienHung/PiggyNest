import assert from 'node:assert/strict';
import { convertAmount } from '../src/utils/currency.ts';
import { convertLedger, summarizePeriods, summarizeRecurringRules } from '../src/utils/ledgerAnalytics.ts';

const rates = [
    { currency: 'SGD', rate_to_ntd: 24, updated_at: '2026-01-01' },
    { currency: 'USD', rate_to_ntd: 30, updated_at: '2026-01-01' },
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
assert.deepEqual(ruleRows, [{ ruleId: 8, count: 2, income: 0, expense: 100, net: -100, lastDay: '2027-03-03' }]);
assert.deepEqual(summarizeRecurringRules(recurringLedger, null, null, ['Salary']).map(row => row.ruleId), [7]);
console.log('Ledger conversion and transfer, recurring-scope checks passed');
