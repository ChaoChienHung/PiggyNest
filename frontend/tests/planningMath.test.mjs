import assert from 'node:assert/strict';
import { computeMonthlyPlanProgress } from '../src/utils/planningMath.ts';

const bank = { id: 1, user_id: 1, name: 'Main', currency: 'NTD' };
const makeEntry = (id, amount, type, date, category = 'Food') => ({
    bank,
    day: date.slice(0, 10),
    amount,
    transaction: {
        transaction_id: `entry:${id}`,
        id,
        piggy_bank_id: 1,
        amount,
        type,
        category,
        date,
    },
});

const entries = [
    makeEntry(1, 50000, 'income', '2026-12-01T09:00:00', 'Salary'),
    makeEntry(2, -12000, 'expense', '2026-12-03T12:00:00', 'Rent'),
    makeEntry(3, -8000, 'expense', '2026-12-05T12:00:00', 'Food'),
    makeEntry(4, -5000, 'transfer_out', '2026-12-07T12:00:00', 'Entertainment'),
    // PiggyBank internal transfers must be excluded from income and spending
    makeEntry(5, -10000, 'transfer', '2026-12-08T12:00:00', 'Transfer Out'),
    makeEntry(6, 10000, 'transfer', '2026-12-08T12:00:00', 'Transfer In'),
    // Unmapped category in target month
    makeEntry(7, -1500, 'expense', '2026-12-10T12:00:00', 'Medical'),
    // Different month must be ignored
    makeEntry(8, -99999, 'expense', '2026-11-28T12:00:00', 'Rent'),
];

const planActual = {
    exists: true,
    income_mode: 'actual',
    manual_income: null,
    savings_target_pct: 30,
    allocations: [
        { name: 'Essentials', percentage: 50, categories: ['Rent', 'Food'] },
        { name: 'Lifestyle', percentage: 10, categories: ['Entertainment'] },
    ],
};

const actualResult = computeMonthlyPlanProgress(entries, '2026-12', planActual);
assert.equal(actualResult.actualIncome, 50000);
assert.equal(actualResult.actualSpending, 26500);
assert.equal(actualResult.actualSavings, 23500);
assert.equal(actualResult.savingsRatePct, 47);
assert.equal(actualResult.incomeBase, 50000);
assert.equal(actualResult.savingsTargetAmount, 15000);
assert.equal(actualResult.savingsGap, 8500);
assert.equal(actualResult.totalAllocatedPct, 60);
assert.equal(actualResult.unallocatedPct, 10);

assert.equal(actualResult.allocations[0].budgetAmount, 25000);
assert.equal(actualResult.allocations[0].spentAmount, 20000);
assert.equal(actualResult.allocations[0].remainingAmount, 5000);
assert.equal(actualResult.allocations[0].utilizationPct, 80);
assert.equal(actualResult.allocations[0].status, 'warning');

assert.equal(actualResult.allocations[1].budgetAmount, 5000);
assert.equal(actualResult.allocations[1].spentAmount, 5000);
assert.equal(actualResult.allocations[1].status, 'warning');

assert.equal(actualResult.unmappedSpending, 1500);
assert.deepEqual(actualResult.unmappedCategories, [{ category: 'Medical', amount: 1500 }]);

// Manual income mode + over-budget check
const planManual = {
    exists: true,
    income_mode: 'manual',
    manual_income: 30000,
    savings_target_pct: 20,
    allocations: [
        { name: 'Essentials', percentage: 50, categories: ['Rent', 'Food'] },
    ],
};
const manualResult = computeMonthlyPlanProgress(entries, '2026-12', planManual);
assert.equal(manualResult.incomeBase, 30000);
assert.equal(manualResult.savingsTargetAmount, 6000);
assert.equal(manualResult.allocations[0].budgetAmount, 15000);
assert.equal(manualResult.allocations[0].spentAmount, 20000);
assert.equal(manualResult.allocations[0].remainingAmount, -5000);
assert.equal(manualResult.allocations[0].status, 'over');

// Zero-income month with spending
const zeroIncome = computeMonthlyPlanProgress(
    [makeEntry(9, -500, 'expense', '2026-10-05T10:00:00', 'Food')],
    '2026-10',
    planActual,
);
assert.equal(zeroIncome.actualIncome, 0);
assert.equal(zeroIncome.savingsRatePct, null);
assert.equal(zeroIncome.allocations[0].budgetAmount, 0);
assert.equal(zeroIncome.allocations[0].spentAmount, 500);
assert.equal(zeroIncome.allocations[0].status, 'over');

console.log('Planning math checks passed');
