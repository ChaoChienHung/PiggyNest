import assert from 'node:assert/strict';
import { buildPlanPieSlices, computePlanReport } from '../src/utils/planningMath.ts';
import { convertGoalChanges, convertGoalRooms, savingsPool } from '../src/utils/goals.ts';

const goal = (id, amount, changes = [], target = null, currency = 'SGD') =>
    ({ id, name: `G${id}`, currency, amount, target, changes });

// Goals are compared with everything the user has, never with one PiggyBank
const holdings = [{ currency: 'SGD', amount: 12000 }, { currency: 'SGD', amount: 5499.8 }];
assert.deepEqual(savingsPool(holdings, [goal(1, 13000), goal(2, 1000.1)], 'SGD', []), { total: 17499.8, setAside: 14000.1, unassigned: 3499.7 });
assert.equal(savingsPool([{ currency: 'SGD', amount: 14500 }], [goal(1, 15000)], 'SGD', []).unassigned, -500);
// "Set aside" is the money saved, never the amount to reach; a reached goal still holds its money
const setAside = (...goals) => savingsPool(holdings, goals, 'SGD', []).setAside;
assert.equal(setAside(goal(1, 1200, [], 15000)), 1200);
assert.equal(setAside(goal(1, 1200, [], 99999)), 1200);
assert.equal(setAside(goal(1, 0, [], 15000)), 0);
assert.equal(setAside(goal(1, 1200, [], 15000), goal(2, 500, [], 500)), 1700);
// Goals in other currencies are converted before they are added
const rates = [['SGD', 25], ['USD', 30]].map(([currency, rate_to_ntd]) =>
    ({ currency, rate_to_ntd, source: 'manual', updated_at: '2027-01-01', web_rate_to_ntd: null }));
assert.deepEqual(savingsPool([{ currency: 'SGD', amount: 2000 }], [goal(1, 100, [], 900), goal(2, 500, [], 9000, 'USD')], 'SGD', rates),
    { total: 2000, setAside: 700, unassigned: 1300 });
// A missing rate gives no figure rather than a wrong one
assert.equal(savingsPool(holdings, [goal(1, 10, [], null, 'EUR')], 'SGD', []), null);
assert.equal(savingsPool([...holdings, { currency: 'EUR', amount: 1 }], [], 'SGD', []), null);

const plan = {
    exists: true, name: 'A', period: 'monthly', start_date: '2027-03-01', income_mode: 'manual', manual_income: 10000, is_active: true,
    allocations: [{ name: 'Fund', kind: 'goal', period: 'monthly', percentage: 40, amount: null, categories: [], piggy_bank_ids: [], goal_ids: [1] }],
};
// A goal item never asks for more than its goals still lack, and stops once they are full.
// Every cycle asks for 4,000 (40% of 10,000).
const filling = (amount, moved, cycle, today, target = 10000) => {
    const own = [goal(1, amount, moved.map(([day, value]) => ({ day, amount: value })), target)];
    const report = computePlanReport([], plan, cycle, today,
        convertGoalChanges(own, 'SGD', []), convertGoalRooms(own, 'SGD', []));
    return { ...report.items[0], goalPct: report.goalPct };
};
const saved = [['2027-03-05', 4000], ['2027-04-05', 4000]];
let fund = filling(8000, saved, 2, '2027-05-10');
assert.deepEqual([fund.available, fund.remaining, fund.status], [2000, 2000, 'pending']);
fund = filling(10000, [...saved, ['2027-05-05', 2000]], 2, '2027-05-10');
assert.deepEqual([fund.available, fund.cycleActual, fund.remaining, fund.status], [2000, 2000, 0, 'full']);
// Later cycles ask for nothing
fund = filling(10000, [...saved, ['2027-05-05', 2000]], 5, '2027-08-10');
assert.deepEqual([fund.available, fund.remaining, fund.status], [0, 0, 'full']);
// Using the money brings the normal amount back, not a debt for everything used or for the full months
const used = [...saved, ['2027-05-05', 2000], ['2027-08-02', -7000]];
fund = filling(3000, used, 5, '2027-08-10');
assert.deepEqual([fund.available, fund.cycleActual, fund.carryIn, fund.status], [4000, 0, 0, 'pending']);
fund = filling(4000, [...used, ['2027-08-20', 1000]], 6, '2027-09-10');
assert.deepEqual([fund.carryIn, fund.available, fund.remaining, fund.status], [3000, 6000, 6000, 'behind']);
// The report for an earlier cycle uses what the goal held then
assert.equal(filling(10000, [...saved, ['2027-05-05', 2000]], 1, '2027-08-10').status, 'met');
// A typo corrected the same day is not saving; before the plan starts a full goal is already done
assert.equal(filling(1000, [['2027-03-05', 5000], ['2027-03-05', -4000]], 0, '2027-03-10').cycleActual, 1000);
assert.equal(filling(10000, [], -1, '2027-02-10').status, 'full');
// Without an amount to reach nothing is capped
assert.equal(filling(50000, saved, 2, '2027-05-10', null).available, 4000);

// PiggyBank targets and goals are separate items: neither changes the other, and their shares add up
const bank = { id: 1, user_id: 1, name: 'Main', currency: 'SGD' };
const both = { ...plan, allocations: [
    { ...plan.allocations[0], name: 'Save', kind: 'target', percentage: 30, piggy_bank_ids: [1], goal_ids: [] },
    { ...plan.allocations[0], percentage: 60 },
] };
const salary = [{ bank, day: '2027-03-02', amount: 10000, transaction: { id: 1, piggy_bank_id: 1, amount: 10000, type: 'income', date: '2027-03-02', transaction_id: 'entry:1' } }];
const own = [goal(1, 6000, [{ day: '2027-03-05', amount: 6000 }], 20000)];
const report = computePlanReport(salary, both, 0, '2027-03-10', convertGoalChanges(own, 'SGD', []), convertGoalRooms(own, 'SGD', []));
assert.deepEqual([report.plannedPct, report.unplannedPct], [90, 10]);
assert.deepEqual(report.items.map(item => [item.cycleActual, item.available, item.status]), [[10000, 3000, 'met'], [6000, 6000, 'met']]);
assert.deepEqual([report.targetToGo, report.goalToGo], [0, 0]);
assert.deepEqual(buildPlanPieSlices(both, 10000, 'monthly').map(slice => [slice.name, slice.sharePct]), [['Save', 30], ['Fund', 60], ['Unplanned', 10]]);
// Setting money aside alone saves nothing in the PiggyBanks, and saving alone fills no goal
const separate = (rows, goals) => computePlanReport(rows, both, 0, '2027-03-10', convertGoalChanges(goals, 'SGD', []), convertGoalRooms(goals, 'SGD', [])).items.map(item => item.cycleActual);
assert.deepEqual(separate([], own), [0, 6000]);
assert.deepEqual(separate(salary, [goal(1, 0, [], 20000)]), [10000, 0]);

console.log('Goal checks passed');
