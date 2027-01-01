import assert from 'node:assert/strict';
import { daysUntil, dueLabel, upcomingItems } from '../src/utils/upcoming.ts';

const today = '2026-12-30';
const pending = (id, expected_date, extra = {}) => ({ id, expected_date, amount: -5, type: 'expense', description: `P${id}`, piggy_bank_name: 'Bank', piggy_bank_currency: 'SGD', ...extra });
const rule = (id, next_run_date, extra = {}) => ({ id, next_run_date, amount: -9, currency: 'SGD', type: 'expense', description: `R${id}`, status: 'active', accounts: [{ piggy_bank_name: 'Bank' }], ...extra });

// Days count calendar days, across a new year
assert.equal(daysUntil('2027-01-02', today), 3);
assert.deepEqual([-2, -1, 0, 1, 7].map(dueLabel), ['2 days overdue', '1 day overdue', 'Today', 'Tomorrow', 'In 7 days']);

// Overdue first, the seventh day included, and nothing undated, later, or stopped
const items = upcomingItems(
    [pending(1, '2027-01-06'), pending(2, null), pending(3, '2026-12-01'), pending(4, '2027-01-07')],
    [rule(1, '2026-12-31'), rule(2, '2026-12-31', { status: 'paused' }), rule(3, '2027-01-03', { end_date: '2027-01-01' })],
    today,
);
assert.deepEqual(items.map(item => [item.key, item.days]), [['pending-3', -29], ['recurring-1', 1], ['pending-1', 7]]);

// A foreign charge shows what will be charged, not the estimate
const [foreign] = upcomingItems([pending(5, today, { amount: -13, original_amount: -10, original_currency: 'USD' })], [], today);
assert.deepEqual([foreign.amount, foreign.currency], [-10, 'USD']);
