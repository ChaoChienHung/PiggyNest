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
assert.equal(cycle1.items[0].cycleActual, 7000);
assert.equal(cycle1.items[0].remaining, 0);
assert.equal(cycle1.items[0].status, 'warning');
// Rental: 1,000 overspend is deducted from the next cycle
assert.equal(cycle1.items[1].carryIn, -1000);
assert.equal(cycle1.items[1].available, 4000);
assert.equal(cycle1.items[1].remaining, 0);
assert.equal(cycle1.items[1].cumulativeBudget, 10000);
assert.equal(cycle1.items[1].cumulativeActual, 10000);
// Savings has no categories, so its whole budget accumulates
assert.equal(cycle1.items[2].remaining, 30000);
assert.equal(cycle1.capRemaining, 30000);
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

// --- Report date: today inside the selected cycle stops counting there
const asOfToday = computePlanReport(entries, actualPlan, 1, '2027-03-01');
assert.equal(asOfToday.asOf, '2027-03-01');
assert.equal(asOfToday.items[0].cycleActual, 7000);
assert.equal(asOfToday.items[1].cycleActual, 0); // Rent on 03-02 is after the report date
assert.equal(asOfToday.cycleSpending, 12500); // plan-cycle totals still cover the whole cycle

// --- Items with their own cycles
const dailyPlan = {
    ...manualPlan,
    allocations: [
        // 300 per day, measured daily, inside a monthly plan
        { name: 'Food', kind: 'cap', period: 'daily', percentage: null, amount: 300, categories: ['Food'], piggy_bank_ids: [] },
        // 10% of a monthly 50,000 converted to weekly: 50,000 × 12 / (365 / 7) × 10% ≈ 1,150.68
        { name: 'Fun', kind: 'cap', period: 'weekly', percentage: 10, amount: null, categories: ['Fun'], piggy_bank_ids: [] },
    ],
};
const foodEntries = [
    makeEntry(20, -200, 'expense', '2027-01-25T12:00:00', 'Food'),
    makeEntry(21, -500, 'expense', '2027-01-26T12:00:00', 'Food'),
    makeEntry(22, -100, 'expense', '2027-01-27T12:00:00', 'Fun'),
];
const day3 = computePlanReport(foodEntries, dailyPlan, 0, '2027-01-27');
const food = day3.items[0];
assert.equal(food.itemCycleStart, '2027-01-27');
assert.equal(food.itemCycleEndExclusive, '2027-01-28');
assert.equal(food.cumulativeBudget, 900);
assert.equal(food.cumulativeActual, 700);
assert.equal(food.carryIn, -100); // +100 on day 1, −200 on day 2
assert.equal(food.available, 200);
assert.equal(food.remaining, 200);
close(food.sharePct, 300 * 365 / 12 * 100 / 50000); // 18.25%
const fun = day3.items[1];
assert.equal(fun.period, 'weekly');
close(fun.cycleBudget, 1150.68);
assert.equal(fun.cycleActual, 100);
assert.equal(fun.itemCycleEndExclusive, '2027-02-01');
close(day3.plannedPct, 28.25);

// --- Targets: net transfers into the linked PiggyBanks; shortfall carries, surplus does not
const banks = {
    1: { id: 1, user_id: 1, name: 'Main', currency: 'NTD' },
    2: { id: 2, user_id: 1, name: 'Savings', currency: 'NTD' },
    3: { id: 3, user_id: 1, name: 'Fund', currency: 'NTD' },
};
let nextId = 100;
const leg = (group, bankId, amount, date) => ({
    bank: banks[bankId],
    day: date.slice(0, 10),
    amount,
    transaction: { transaction_id: group, id: nextId++, piggy_bank_id: bankId, amount, type: 'transfer', category: 'Transfer', date },
});
const transfer = (group, from, to, amount, date) => [leg(group, from, -amount, date), leg(group, to, amount, date)];
const targetPlan = {
    ...manualPlan,
    allocations: [
        { name: 'Savings', kind: 'target', period: 'monthly', percentage: 30, amount: null, categories: [], piggy_bank_ids: [2, 3] },
    ],
};
const targetEntries = [
    // Cycle 0 (target 15,000): saves 10,000 into Savings and 2,000 into Fund, moves 3,000 between them
    ...transfer('t1', 1, 2, 10000, '2027-01-26T09:00:00'),
    ...transfer('t2', 1, 3, 2000, '2027-02-01T09:00:00'),
    ...transfer('t3', 2, 3, 3000, '2027-02-02T09:00:00'),
    // Cycle 1 (target 15,000 + 3,000 owed): saves 20,000, withdraws 1,000
    ...transfer('t4', 1, 2, 20000, '2027-02-26T09:00:00'),
    ...transfer('t5', 3, 1, 1000, '2027-03-05T09:00:00'),
    // Cycle 2: nothing yet; the 1,000 surplus from cycle 1 lowers the target
];
const t0 = computePlanReport(targetEntries, targetPlan, 0).items[0];
assert.equal(t0.kind, 'target');
assert.equal(t0.cycleActual, 12000);
assert.equal(t0.remaining, 3000);
assert.equal(t0.status, 'pending');
const t1 = computePlanReport(targetEntries, targetPlan, 1).items[0];
assert.equal(t1.carryIn, 3000);
assert.equal(t1.available, 18000);
assert.equal(t1.cycleActual, 19000);
assert.equal(t1.remaining, 0);
assert.equal(t1.status, 'met');
const t2 = computePlanReport(targetEntries, targetPlan, 2).items[0];
assert.equal(t1.ahead, 1000);
assert.equal(t2.carryIn, -1000);
assert.equal(t2.available, 14000);
assert.equal(t2.ahead, 0);
assert.equal(t2.cumulativeActual, 31000);
const t2Report = computePlanReport(targetEntries, targetPlan, 2);
assert.equal(t2Report.targetToGo, 14000);
assert.equal(t2Report.cycleSpending, 0); // transfers are never spending
// A surplus larger than the next target covers it whole and keeps carrying
const lumpEntries = transfer('l1', 1, 2, 40000, '2027-01-26T09:00:00');
const covered = computePlanReport(lumpEntries, targetPlan, 1).items[0];
assert.equal(covered.carryIn, -25000);
assert.equal(covered.available, 0);
assert.equal(covered.remaining, 0);
assert.equal(covered.ahead, 10000);
assert.equal(covered.status, 'met');
assert.equal(computePlanReport(lumpEntries, targetPlan, 2).items[0].available, 5000);
// Taking savings back out uses up the surplus before anything is owed again
const withdrawn = computePlanReport(
    [...lumpEntries, ...transfer('l2', 2, 1, 12000, '2027-02-26T09:00:00')], targetPlan, 1,
).items[0];
assert.equal(withdrawn.remaining, 2000);
assert.equal(withdrawn.status, 'pending');
// Saved is the change in the linked balance: pay in, spending out, and money moved in or out
const flow = (bankId, amount, type, date) => ({
    bank: banks[bankId],
    day: date.slice(0, 10),
    amount,
    transaction: { transaction_id: `entry:${nextId}`, id: nextId++, piggy_bank_id: bankId, amount, type, category: 'Any', date },
});
const balanceItem = computePlanReport([
    flow(2, 30000, 'income', '2027-01-26T09:00:00'),
    flow(2, -8000, 'expense', '2027-01-27T09:00:00'),
    flow(3, 1000, 'transfer_in', '2027-01-28T09:00:00'),
    flow(3, -500, 'transfer_out', '2027-01-28T09:00:00'),
    flow(1, 9000, 'income', '2027-01-28T09:00:00'), // not linked
    ...transfer('b1', 2, 3, 4000, '2027-01-29T09:00:00'), // between linked PiggyBanks
    ...transfer('b2', 2, 1, 2500, '2027-01-30T09:00:00'),
], targetPlan, 0).items[0];
assert.equal(balanceItem.cycleActual, 20000);
assert.equal(balanceItem.ahead, 5000);
// Falling behind: a later cycle with a carried shortfall is "behind"
const behind = computePlanReport(targetEntries.slice(0, 2), targetPlan, 1).items[0];
assert.equal(behind.carryIn, 5000);
assert.equal(behind.status, 'behind');

// Pie: a daily fixed amount shows as its monthly equivalent
const dailyPie = buildPlanPieSlices(dailyPlan, 50000, 'monthly');
close(dailyPie[0].amount, 9125);

// Income goal: progress for the selected cycle only; it never carries over or changes budgets
const goalPlan = {
    exists: true, name: 'Goal', period: 'monthly', start_date: '2027-03-01', income_mode: 'manual', manual_income: 1000, is_active: true,
    allocations: [{ name: 'Fun', kind: 'cap', period: 'monthly', percentage: 10, amount: null, categories: ['Fun'], piggy_bank_ids: [] }],
};
const goalEntry = (id, day, amount, type = 'income') => ({
    bank: { id: 1, name: 'Main', currency: 'SGD' }, day, amount,
    transaction: { id, piggy_bank_id: 1, amount, type, date: day, transaction_id: `entry:${id}` },
});
const goalEntries = [
    goalEntry(1, '2027-03-05', 700), goalEntry(2, '2027-03-06', 300, 'transfer'), goalEntry(3, '2027-03-07', -50, 'expense'),
    goalEntry(4, '2027-04-05', 1200), goalEntry(5, '2027-04-25', 90),
];
const goalAt = (cycle, today) => computePlanReport(goalEntries, goalPlan, cycle, today);
assert.deepEqual(goalAt(0, '2027-03-20').incomeGoal, { goal: 1000, received: 700, remaining: 300, above: 0, status: 'pending' });
assert.equal(goalAt(0, '2027-03-31').incomeGoal.status, 'pending');
assert.equal(goalAt(0, '2027-04-01').incomeGoal.status, 'short');
assert.deepEqual(goalAt(1, '2027-04-10').incomeGoal, { goal: 1000, received: 1200, remaining: 0, above: 200, status: 'met' });
assert.equal(goalAt(1, '2027-04-10').items[0].cycleBudget, 100);
assert.equal(goalAt(-1, '2027-02-10').incomeGoal, null);
assert.equal(computePlanReport(goalEntries, { ...goalPlan, income_mode: 'actual', manual_income: null }, 0, '2027-03-20').incomeGoal, null);

// --- Only the chosen categories count as income, in either income mode
{
    const paid = [
        makeEntry(901, 5000, 'income', '2027-01-26T12:00:00', 'Salary'),
        makeEntry(902, 700, 'income', '2027-01-27T12:00:00', 'Interest'),
    ];
    const base = {
        exists: true, name: 'I', period: 'monthly', start_date: '2027-01-25', income_mode: 'actual', manual_income: null, is_active: true,
        allocations: [{ name: 'Food', kind: 'cap', period: 'monthly', percentage: 10, amount: null, categories: ['Food'], piggy_bank_ids: [] }],
    };
    const run = extra => computePlanReport(paid, { ...base, ...extra }, 0, '2027-02-01');
    const all = run({});
    assert.deepEqual([all.incomeBase, all.otherIncome, all.items[0].available], [5700, 0, 570]);
    const salary = run({ income_categories: ['salary'] });
    assert.deepEqual([salary.incomeBase, salary.otherIncome, salary.items[0].available], [5000, 700, 500]);
    const goal = run({ income_categories: ['Salary'], income_mode: 'manual', manual_income: 6000 });
    assert.deepEqual([goal.incomeGoal.received, goal.incomeGoal.remaining, goal.otherIncome, goal.incomeBase], [5000, 1000, 700, 6000]);
}

// A limit is the most a cap may hold: budget above it is dropped and never carries
{
    const paid = (id, day, amount) => ({ bank: { id: 1, currency: 'SGD' }, day, amount, transaction: { id, piggy_bank_id: 1, amount, type: 'expense', category: 'Healthcare', date: day, transaction_id: `entry:${id}` } });
    const at = (rows, cycle, limit) => {
        const item = computePlanReport(rows, {
            exists: true, name: 'L', period: 'monthly', start_date: '2027-03-01', income_mode: 'manual', manual_income: 11200, is_active: true,
            allocations: [{ name: 'Health', kind: 'cap', period: 'monthly', percentage: null, amount: 560, categories: ['Healthcare'], piggy_bank_ids: [], limit }],
        }, cycle).items[0];
        return [item.carryIn, item.available, item.remaining, item.overflow];
    };
    assert.deepEqual(at([], 4, 3000), [2240, 2800, 2800, 0]);
    assert.deepEqual(at([], 5, 3000), [2800, 3000, 3000, 360]);
    assert.deepEqual(at([], 6, 3000), [3000, 3000, 3000, 560]);
    assert.deepEqual(at([], 6, null), [3360, 3920, 3920, 0]);
    // Spending makes room again; what overflowed before is not given back
    assert.deepEqual(at([paid(1, '2027-09-10', -1000)], 7, 3000), [2000, 2560, 2560, 0]);
    // Overspending is still deducted from the next cycle
    assert.deepEqual(at([paid(1, '2027-03-10', -700)], 1, 3000), [-140, 420, 420, 0]);
    // A limit below one cycle's budget holds from the start
    assert.deepEqual(at([], 0, 500), [0, 500, 500, 60]);
}

console.log('Planning math checks passed');
