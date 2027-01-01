import assert from 'node:assert/strict';
import { draggedPoints, periodDays, pointPositions, zoomedTimeframe } from '../src/utils/chartZoom.ts';

assert.deepEqual(pointPositions([0, 1, 10], 'time'), [0, 0.1, 1]);
assert.deepEqual(pointPositions([0, 1, 10], 'points'), [0, 0.5, 1]);
assert.deepEqual(pointPositions([0, 1], 'bars'), [0.25, 0.75]);
assert.deepEqual(pointPositions([5], 'time'), [0.5]);

// The same drag in either direction picks the same points
assert.deepEqual(draggedPoints([0, 0.25, 0.5, 0.75, 1], 0.2, 0.8), [1, 3]);
assert.deepEqual(draggedPoints([0, 0.25, 0.5, 0.75, 1], 0.8, 0.2), [1, 3]);

// Whole months and years, including a leap February, never wider than the range already set
assert.deepEqual(periodDays('2027-12', '2028-02', 'month', null, null), { from: '2027-12-01', to: '2028-02-29' });
assert.deepEqual(periodDays('2026', '2027', 'year', null, null), { from: '2026-01-01', to: '2027-12-31' });
assert.deepEqual(periodDays('2026-11-03', '2026-11-09', 'day', null, null), { from: '2026-11-03', to: '2026-11-09' });
assert.deepEqual(periodDays('2026-10', '2026-12', 'month', '2026-10-15', '2026-12-10'), { from: '2026-10-15', to: '2026-12-10' });

assert.deepEqual([['year', 2], ['month', 3], ['month', 4], ['day', 2]].map(([scale, count]) => zoomedTimeframe(scale, count)), ['month', 'day', 'month', 'day']);
