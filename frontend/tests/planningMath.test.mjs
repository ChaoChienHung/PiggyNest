import assert from 'node:assert/strict';
import {
    buildPlanPieSlices,
    computePlanReport,
    convertPeriodAmount,
    cycleIndexFor,
    cycleStart,
} from '../src/utils/planningMath.ts';

const close = (actual, expected, eps = 0.01) =>
    assert.ok(Math.abs(actual - expected) <= eps, `${actual} !== ${expected}`);

// --- Period conversion: through the yearly amount (1 year = 12 months = 365 days, 1 week = 7 days)
assert.equal(convertPeriodAmount(30000, 'monthly', 'yearly'), 360000);
close(convertPeriodAmount(30000, 'monthly', 'daily'), 986.30);
close(convertPeriodAmount(30000, 'monthly', 'weekly'), 6904.11);
close(convertPeriodAmount(7, 'daily', 'weekly'), 49);
close(convertPeriodAmount(convertPeriodAmount(1234, 'weekly', 'daily'), 'daily', 'weekly'), 1234);

// --- Cycles are counted from the start date
assert.equal(cycleStart('2027-01-25', 'monthly', 0), '2027-01-25');
assert.equal(cycleStart('2027-01-25', 'monthly', 1), '2027-02-25');
assert.equal(cycleStart('2027-01-25', 'monthly', 12), '2028-01-25');
assert.equal(cycleStart('2027-01-31', 'monthly', 1), '2027-02-28'); // clamped
assert.equal(cycleStart('2027-01-31', 'monthly', 2), '2027-03-31'); // measured from the original start
assert.equal(cycleStart('2028-02-29', 'yearly', 1), '2029-02-28');
assert.equal(cycleStart('2027-01-06', 'weekly', 2), '2027-01-20');
assert.equal(cycleIndexFor('2027-01-25', 'monthly', '2027-01-24'), -1);
assert.equal(cycleIndexFor('2027-01-25', 'monthly', '2027-01-25'), 0);
assert.equal(cycleIndexFor('2027-01-25', 'monthly', '2027-02-24'), 0);
assert.equal(cycleIndexFor('2027-01-25', 'monthly', '2027-02-25'), 1);
assert.equal(cycleIndexFor('2027-01-31', 'monthly', '2027-02-28'), 1);
assert.equal(cycleIndexFor('2027-01-31', 'monthly', '2027-03-30'), 1);
assert.equal(cycleIndexFor('2027-01-06', 'weekly', '2027-01-19'), 1);
assert.equal(cycleIndexFor('2027-01-06', 'daily', '2027-01-06'), 0);
assert.equal(cycleIndexFor('2027-03-15', 'yearly', '2028-03-14'), 0);
assert.equal(cycleIndexFor('2027-03-15', 'yearly', '2028-03-15'), 1);

// --- Report with rollover
const bank = { id: 1, user_id: 1, name: 'Main', currency: 'NTD' };
const makeEntry = (id, amount, type, date, category = 'Food') => ({
    bank,
    day: date.slice(0, 10),
    amount,
    transaction: { transaction_id: `entry:${id}`, id, piggy_bank_id: 1, amount, type, category, date },
});

const entries = [
    // Before the plan starts: ignored
    makeEntry(1, -99999, 'expense', '2027-01-24T12:00:00', 'Rent'),
    // Cycle 0: 2027-01-25 .. 2027-02-24
    makeEntry(2, 40000, 'income', '2027-01-25T09:00:00', 'Salary'),
    makeEntry(3, 10000, 'income', '2027-02-10T09:00:00', 'Bonus'), // all income in the cycle counts
    makeEntry(4, -3000, 'expense', '2027-01-30T12:00:00', 'Utilities'),
    makeEntry(5, -6000, 'expense', '2027-02-01T12:00:00', 'Rent'),
    // PiggyBank internal transfers are excluded
    makeEntry(6, -10000, 'transfer', '2027-02-02T12:00:00', 'Transfer Out'),
    makeEntry(7, 10000, 'transfer', '2027-02-02T12:00:00', 'Transfer In'),
    // Cycle 1: 2027-02-25 .. 2027-03-24
    makeEntry(8, 50000, 'income', '2027-02-25T09:00:00', 'Salary'),
    makeEntry(9, -7000, 'expense', '2027-03-01T12:00:00', 'Utilities'),
    makeEntry(10, -4000, 'expense', '2027-03-02T12:00:00', 'Rent'),
    makeEntry(11, -1500, 'transfer_out', '2027-03-03T12:00:00', 'Medical'),
];

const actualPlan = {
    exists: true,
    name: 'My Plan',
    period: 'monthly',
    start_date: '2027-01-25',
    income_mode: 'actual',
    manual_income: null,
    allocations: [
        { name: 'Utilities', percentage: 10, amount: null, categories: ['Utilities'] },
        { name: 'Rental', percentage: 10, amount: null, categories: ['Rent'] },
        { name: 'Savings', percentage: 30, amount: null, categories: [] },
    ],
};

const cycle0 = computePlanReport(entries, actualPlan, 0);
assert.equal(cycle0.cycleStart, '2027-01-25');
assert.equal(cycle0.cycleEndExclusive, '2027-02-25');
assert.equal(cycle0.cycleIncome, 50000);
assert.equal(cycle0.cycleSpending, 9000);
assert.equal(cycle0.incomeBase, 50000);
assert.equal(cycle0.items[0].cycleBudget, 5000);
assert.equal(cycle0.items[0].carryIn, 0);
assert.equal(cycle0.items[0].remaining, 2000);
assert.equal(cycle0.items[1].remaining, -1000);
assert.equal(cycle0.items[1].status, 'over');
assert.equal(cycle0.plannedPct, 50);
assert.equal(cycle0.unplannedPct, 50);

const cycle1 = computePlanReport(entries, actualPlan, 1);
// Utilities: 2,000 surplus carries in; 5,000 new budget; 7,000 spent → exactly 0 left
assert.equal(cycle1.items[0].carryIn, 2000);
assert.equal(cycle1.items[0].available, 7000);
assert.equal(cycle1.items[0].cycleSpent, 7000);
assert.equal(cycle1.items[0].remaining, 0);
assert.equal(cycle1.items[0].status, 'warning');
// Rental: 1,000 overspend is deducted from the next cycle
assert.equal(cycle1.items[1].carryIn, -1000);
assert.equal(cycle1.items[1].available, 4000);
assert.equal(cycle1.items[1].remaining, 0);
assert.equal(cycle1.items[1].cumulativeBudget, 10000);
assert.equal(cycle1.items[1].cumulativeSpent, 10000);
// Savings has no categories, so its whole budget accumulates
assert.equal(cycle1.items[2].remaining, 30000);
assert.equal(cycle1.totalRemaining, 30000);
assert.deepEqual(cycle1.unmappedCategories, [{ category: 'Medical', amount: 1500 }]);

// Before the start date
const before = computePlanReport(entries, actualPlan, -1);
assert.equal(before.cycleCount, 0);
assert.equal(before.items[0].cumulativeBudget, 0);

// --- Manual expected income with a fixed-amount cap
const manualPlan = {
    ...actualPlan,
    income_mode: 'manual',
    manual_income: 50000,
    allocations: [
        { name: '孝親費・父', percentage: 10, amount: null, categories: [] },
        { name: '孝親費・母', percentage: 10, amount: null, categories: [] },
        { name: '儲蓄', percentage: 30, amount: null, categories: [] },
        { name: 'Utilities', percentage: 10, amount: null, categories: ['Utilities'] },
        { name: 'Rental', percentage: null, amount: 5000, categories: ['Rent'] },
        { name: '個人發展投資', percentage: 10, amount: null, categories: [] },
        { name: '理財投資', percentage: 10, amount: null, categories: [] },
    ],
};
const manual1 = computePlanReport(entries, manualPlan, 1);
assert.equal(manual1.incomeBase, 50000);
assert.equal(manual1.items[4].sharePct, 10);
assert.equal(manual1.items[4].cumulativeBudget, 10000);
assert.equal(manual1.plannedPct, 90);
assert.equal(manual1.unplannedPct, 10);

// --- Pie slices: planned shares plus "Unplanned", converted to the display period
const monthlySlices = buildPlanPieSlices(manualPlan, 50000, 'monthly');
assert.equal(monthlySlices.length, 8);
assert.deepEqual(monthlySlices.map(s => s.sharePct), [10, 10, 30, 10, 10, 10, 10, 10]);
assert.equal(monthlySlices[2].amount, 15000);
assert.equal(monthlySlices[4].amount, 5000);
const unplanned = monthlySlices[7];
assert.equal(unplanned.isUnplanned, true);
assert.equal(unplanned.amount, 5000);
const yearlySlices = buildPlanPieSlices(manualPlan, 50000, 'yearly');
assert.equal(yearlySlices[2].amount, 180000);
const dailySlices = buildPlanPieSlices(manualPlan, 50000, 'daily');
close(dailySlices[2].amount, 493.15);
const weeklySlices = buildPlanPieSlices(manualPlan, 50000, 'weekly');
close(weeklySlices[2].amount, 3452.05);

// A fully planned budget has no "Unplanned" slice
const full = buildPlanPieSlices(
    { ...manualPlan, allocations: [{ name: 'All', percentage: 100, amount: null, categories: [] }] },
    50000,
    'monthly',
);
assert.equal(full.length, 1);

console.log('Planning math checks passed');
