import assert from 'node:assert/strict';
import { computePlanReport } from '../src/utils/planningMath.ts';
import { convertPocketChanges, summarizePocketBanks, targetsOverlap } from '../src/utils/pockets.ts';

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

console.log('Savings pocket checks passed');
