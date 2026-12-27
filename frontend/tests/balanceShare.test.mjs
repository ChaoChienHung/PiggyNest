import assert from 'node:assert/strict';
import { balanceOn, percentToMicros, shareOfBalance } from '../src/utils/balanceShare.ts';

const share = (balance, percent) => shareOfBalance(balance, percentToMicros(percent));

// The same cases as backend/tests/test_balance_percent.py.
assert.equal(share(100_000, '1.5'), 1_500);
assert.equal(share(1_000_000, '0.0041'), 41);
assert.equal(share(50, '1'), 1);
assert.equal(share(49, '1'), 0);
assert.equal(share(12_345, '100'), 12_345);
assert.equal(share(0, '5'), 0);
assert.equal(share(-100_000, '5'), 0);

for (const bad of ['', '.', '0', '100.01', '-1', '0.0000001', 'abc']) assert.equal(percentToMicros(bad), null, bad);
assert.equal(percentToMicros('.5'), 500_000);

const entries = [
    { date: '2026-01-01T00:00:00', amount: 1000 },
    { date: '2026-02-28T23:59:59', amount: -0.1 },
    { date: '2026-03-01T00:00:00', amount: 500 },
];
assert.equal(balanceOn(entries, '2026-02-28'), 99_990);
assert.equal(balanceOn(entries, '2025-12-31'), 0);

console.log('balanceShare tests passed');
