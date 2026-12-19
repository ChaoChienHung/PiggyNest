import assert from 'node:assert/strict';
import { anchorInPeriod, daysInMonthNoLeap, repeatDayFrom } from '../src/utils/recurrence.ts';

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
console.log('Recurrence day checks passed');
