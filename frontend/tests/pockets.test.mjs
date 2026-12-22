import assert from 'node:assert/strict';
import { buildPlanPieSlices, computePlanReport } from '../src/utils/planningMath.ts';
import { convertPocketChanges, convertPocketRooms, keptPockets, needsRefill, summarizePocketBanks, targetsOverlap } from '../src/utils/pockets.ts';

const banks = [
    { id: 1, user_id: 1, name: 'Main', currency: 'SGD' },
    { id: 2, user_id: 1, name: 'Euro', currency: 'EUR' },
];
const pocket = (id, bankId, amount, changes = [], goal = null) =>
    ({ id, piggy_bank_id: bankId, name: `P${id}`, amount, goal, changes });
const entry = (amount, type = 'income') => ({ bank: banks[0], transaction: { id: 1, piggy_bank_id: 1, amount, type, date: '2027-03-02' } });

// Only the ledger moves the balance; pockets split it, and the rest is unassigned
const summary = summarizePocketBanks([pocket(1, 1, 12000), pocket(2, 1, 1000.1)], banks, [entry(18000), entry(-500.2, 'expense')]);
assert.equal(summary.length, 1);
assert.equal(summary[0].balance, 17499.8);
assert.equal(summary[0].unassigned, 4499.7);
assert.equal(summarizePocketBanks([pocket(1, 1, 15000)], banks, [entry(14500)])[0].unassigned, -500);

// A target that follows a pocket counts its adjustments, not its starting amount or the ledger
const plan = {
    exists: true, name: 'A', period: 'monthly', start_date: '2027-03-01', income_mode: 'manual', manual_income: 10000, is_active: true,
    allocations: [{ name: 'Fund', kind: 'target', period: 'monthly', percentage: 40, amount: null, categories: [], piggy_bank_ids: [], pocket_ids: [1] }],
};
const pockets = [
    pocket(1, 1, 17000, [
        { day: '2027-02-20', amount: 900 }, // before the plan
        { day: '2027-03-10', amount: 5000 },
        { day: '2027-04-05', amount: -200 },
        { day: '2027-04-20', amount: 700 }, // after the report date
    ]),
    pocket(2, 1, 50, [{ day: '2027-03-10', amount: 50 }]),
];
const changes = convertPocketChanges(pockets, banks, 'SGD', []);
const march = computePlanReport([], plan, 0, '2027-04-10', changes).items[0];
assert.equal(march.cycleActual, 5000);
assert.equal(march.ahead, 1000);
const april = computePlanReport([], plan, 1, '2027-04-10', changes).items[0];
assert.equal(april.available, 3000);
assert.equal(april.cycleActual, -200);
assert.equal(april.remaining, 3200);
assert.equal(computePlanReport([], plan, -1, '2027-02-25', changes).items[0].cycleActual, 0);
// No rate for the pocket's currency: leave it out rather than count euros as dollars
assert.deepEqual(convertPocketChanges([pocket(3, 2, 10, [{ day: '2027-03-10', amount: 10 }])], banks, 'SGD', []), []);

const links = (piggyBankIds, pocketIds) => ({ piggyBankIds, pocketIds });
assert.equal(targetsOverlap(links([], [1]), links([], [2]), pockets), false);
assert.equal(targetsOverlap(links([], [1]), links([], [1]), pockets), true);
assert.equal(targetsOverlap(links([], [1]), links([1], []), pockets), true);
assert.equal(targetsOverlap(links([1], []), links([], [2]), pockets), true);
assert.equal(targetsOverlap(links([2], []), links([], [1]), pockets), false);

// Another plan's target on the whole PiggyBank counts only money no pocket claims
const investPlan = { ...plan, allocations: [{ ...plan.allocations[0], name: 'Invest', piggy_bank_ids: [1], pocket_ids: [] }] };
const ledger = (id, day, amount, type) => ({
    bank: banks[0], day, amount, transaction: { id, piggy_bank_id: 1, amount, type, date: day, transaction_id: `entry:${id}` },
});
const invest = (rows, moved) => computePlanReport(rows, investPlan, 0, '2027-03-31', convertPocketChanges(
    [pocket(1, 1, 15000, moved)], banks, 'SGD', [])).items[0].cycleActual;
const salary = ledger(1, '2027-03-01', 6000, 'income');
assert.equal(invest([salary], []), 6000);
// 1,000 of the salary goes to the fund, so only 5,000 is saved for investing
assert.equal(invest([salary], [{ day: '2027-03-02', amount: 1000 }]), 5000);
// Paying an emergency from the fund does not undo what was saved for investing
assert.equal(invest([salary, ledger(2, '2027-03-10', -3000, 'expense')], [{ day: '2027-03-10', amount: -3000 }]), 6000);
// Pockets in other PiggyBanks change nothing
assert.equal(computePlanReport([salary], investPlan, 0, '2027-03-31',
    [{ pocketId: 9, piggyBankId: 2, day: '2027-03-02', amount: 500 }]).items[0].cycleActual, 6000);

// Set-aside money stays visible to plans that do not fill it
const kept = (amount, balance, planned = []) => keptPockets(
    summarizePocketBanks([pocket(1, 1, amount, [], 15000)], banks, [entry(balance)]), planned).map(item => item.status);
assert.deepEqual(kept(15000, 20000), ['kept']);
assert.deepEqual(kept(12000, 20000), ['below']);
assert.deepEqual(kept(15000, 14000), ['used']);
assert.deepEqual(kept(15000, 20000, [1]), []);
assert.deepEqual(kept(0, 20000), []);

// Refill reminder: only after the goal was reached once
assert.equal(needsRefill(pocket(1, 1, 5000, [{ day: '2027-03-05', amount: 5000 }], 15000)), false);
assert.equal(needsRefill(pocket(1, 1, 12000, [{ day: '2027-03-05', amount: 15000 }, { day: '2027-06-05', amount: -3000 }], 15000)), true);
assert.equal(needsRefill(pocket(1, 1, 12000, [{ day: '2027-06-05', amount: -3000 }], 15000)), true);
assert.equal(needsRefill(pocket(1, 1, 15000, [{ day: '2027-06-05', amount: -3000 }, { day: '2027-07-05', amount: 3000 }], 15000)), false);
assert.equal(needsRefill(pocket(1, 1, 1000, [{ day: '2027-06-05', amount: -3000 }])), false);

// A plan never asks for more than its target still lacks, and stops once the target is full.
// Every cycle asks for 4,000 (40% of 10,000).
const filling = (amount, moved, cycle, today, goal = 10000) => {
    const own = [pocket(1, 1, amount, moved.map(([day, value]) => ({ day, amount: value })), goal)];
    const report = computePlanReport([], plan, cycle, today,
        convertPocketChanges(own, banks, 'SGD', []), convertPocketRooms(own, banks, 'SGD', []));
    return { ...report.items[0], plannedPct: report.plannedPct, slices: buildPlanPieSlices(plan, 10000, 'monthly', report.items.map(i => i.plannedFraction)) };
};
const saved = [['2027-03-05', 4000], ['2027-04-05', 4000]];
let fund = filling(8000, saved, 2, '2027-05-10');
assert.deepEqual([fund.available, fund.remaining, fund.status, fund.plannedPct], [2000, 2000, 'pending', 20]);
assert.equal(fund.slices.find(slice => slice.isUnplanned).amount, 8000);
fund = filling(10000, [...saved, ['2027-05-05', 2000]], 2, '2027-05-10');
assert.deepEqual([fund.available, fund.cycleActual, fund.remaining, fund.status], [2000, 2000, 0, 'full']);
// Later cycles ask for nothing and the share is unplanned
fund = filling(10000, [...saved, ['2027-05-05', 2000]], 5, '2027-08-10');
assert.deepEqual([fund.available, fund.remaining, fund.status, fund.plannedPct], [0, 0, 'full', 0]);
assert.deepEqual(fund.slices.map(slice => slice.name), ['Unplanned']);
// Using the money brings the normal amount back, not a debt for everything used or for the full months
const used = [...saved, ['2027-05-05', 2000], ['2027-08-02', -7000]];
fund = filling(3000, used, 5, '2027-08-10');
assert.deepEqual([fund.available, fund.cycleActual, fund.carryIn, fund.status, fund.plannedPct], [4000, 0, 0, 'pending', 40]);
fund = filling(4000, [...used, ['2027-08-20', 1000]], 6, '2027-09-10');
assert.deepEqual([fund.carryIn, fund.available, fund.remaining, fund.status], [3000, 6000, 6000, 'behind']);
// The report for an earlier cycle uses what the target held then
assert.equal(filling(10000, [...saved, ['2027-05-05', 2000]], 1, '2027-08-10').status, 'met');
// A typo corrected the same day is not saving; before the plan starts a full target is already released
assert.equal(filling(1000, [['2027-03-05', 5000], ['2027-03-05', -4000]], 0, '2027-03-10').cycleActual, 1000);
assert.deepEqual([filling(10000, [], -1, '2027-02-10').status, filling(10000, [], -1, '2027-02-10').plannedPct], ['full', 0]);
assert.equal(filling(9000, [], -1, '2027-02-10').plannedPct, 10);
// Without a goal nothing is capped
assert.equal(filling(50000, saved, 2, '2027-05-10', null).available, 4000);

console.log('Savings pocket checks passed');
