import assert from 'node:assert/strict';
import { anchorInPeriod, daysInMonthNoLeap, nextRunOn, periodStart, repeatDayFrom, runAfter } from '../src/utils/recurrence.ts';

assert.deepEqual(repeatDayFrom('2026-12-19'), { monthDay: 19, weekday: 5, month: 12 }); // a Saturday
assert.equal(repeatDayFrom('2026-01-31').monthDay, 28);
assert.equal(anchorInPeriod('2026-12-19', 'monthly', { monthDay: 8, weekday: 0, month: 1 }), '2026-12-08');
assert.equal(anchorInPeriod('2026-12-19', 'monthly', { monthDay: 28, weekday: 0, month: 1 }), '2026-12-28');
// Same Monday-to-Sunday week: 2026-12-19 is Saturday; Monday is 12-14, Sunday 12-20.
assert.equal(anchorInPeriod('2026-12-19', 'weekly', { monthDay: 1, weekday: 0, month: 1 }), '2026-12-14');
assert.equal(anchorInPeriod('2026-12-19', 'weekly', { monthDay: 1, weekday: 6, month: 1 }), '2026-12-20');
assert.equal(anchorInPeriod('2027-01-01', 'weekly', { monthDay: 1, weekday: 0, month: 1 }), '2026-12-28');
assert.equal(anchorInPeriod('2026-12-19', 'yearly', { monthDay: 31, weekday: 0, month: 2 }), '2026-02-28');
assert.equal(anchorInPeriod('2026-12-19', 'yearly', { monthDay: 15, weekday: 0, month: 4 }), '2026-04-15');
assert.equal(anchorInPeriod('2026-12-19', 'daily', { monthDay: 1, weekday: 0, month: 1 }), '2026-12-19');
assert.equal(daysInMonthNoLeap(2), 28);

assert.equal(periodStart('2026-12-26', 'monthly'), '2026-12-01');
assert.equal(periodStart('2026-12-26', 'weekly'), '2026-12-21');
assert.equal(periodStart('2026-12-26', 'yearly'), '2026-01-01');

const run = (overrides) => nextRunOn({
    today: '2026-12-26', currentRun: null, frequency: 'monthly', interval: 1,
    pick: { monthDay: 5, weekday: 0, month: 3 }, flexible: false, ...overrides,
});
// New schedules: the first picked day from today on.
assert.equal(run({}), '2027-01-05');
assert.equal(run({ pick: { monthDay: 26, weekday: 0, month: 3 } }), '2026-12-26');
assert.equal(run({ interval: 3 }), '2027-01-05');
assert.equal(run({ frequency: 'weekly' }), '2026-12-28');
assert.equal(run({ frequency: 'yearly' }), '2027-03-05');
assert.equal(run({ frequency: 'daily' }), '2026-12-26');
assert.equal(run({ flexible: true }), '2027-01-01');
// Edited schedules keep their own period and interval.
assert.equal(run({ currentRun: '2027-01-19' }), '2027-01-05');
assert.equal(run({ currentRun: '2026-12-28', interval: 3 }), '2027-03-05');
assert.equal(run({ currentRun: '2027-06-08', flexible: true }), '2027-06-01');
// Still due this month: staged now instead of skipped.
assert.equal(run({ currentRun: '2026-12-28', flexible: true }), '2026-12-01');
console.log('Recurrence day checks passed');

// The run after a first one, clamped to shorter months like the backend.
assert.equal(runAfter('2027-01-05', 'monthly', 1), '2027-02-05');
assert.equal(runAfter('2027-01-31', 'monthly', 1), '2027-02-28');
assert.equal(runAfter('2026-11-30', 'monthly', 3), '2027-02-28');
assert.equal(runAfter('2028-02-29', 'yearly', 1), '2029-02-28');
assert.equal(runAfter('2026-12-28', 'weekly', 2), '2027-01-11');
assert.equal(runAfter('2026-12-31', 'daily', 1), '2027-01-01');
