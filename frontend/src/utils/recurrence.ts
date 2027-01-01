import type { RecurrenceFrequency } from '../types';

/** Days offered for a monthly schedule: 1–28 exist in every month, so no run is ever moved. */
export const MONTH_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'] as const;

/** Days in a month of a non-leap year: a yearly schedule never runs on 29 February. */
export const daysInMonthNoLeap = (month: number) => [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];

/** The day a schedule runs on, as the owner picks it. Weekday: 0 = Monday … 6 = Sunday. */
export interface RepeatDay {
    monthDay: number;
    weekday: number;
    month: number;
}

const pad = (value: number) => String(value).padStart(2, '0');
const parts = (iso: string) => iso.slice(0, 10).split('-').map(Number) as [number, number, number];

/** Default picks from a calendar date, clamped to what each picker offers. */
export const repeatDayFrom = (iso: string): RepeatDay => {
    const [y, m, d] = parts(iso);
    const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
    return { monthDay: Math.min(d, 28), weekday, month: m === 2 && d === 29 ? 2 : m };
};

/**
 * The schedule's first run date: the picked day inside the same period (month, Monday-to-Sunday
 * week, or year) as `iso`. The backend repeats from it, so its day becomes the schedule's day.
 */
export const anchorInPeriod = (iso: string, frequency: RecurrenceFrequency, pick: RepeatDay): string => {
    const [y, m, d] = parts(iso);
    if (frequency === 'monthly') return `${y}-${pad(m)}-${pad(pick.monthDay)}`;
    if (frequency === 'yearly') {
        return `${y}-${pad(pick.month)}-${pad(Math.min(pick.monthDay, daysInMonthNoLeap(pick.month)))}`;
    }
    if (frequency === 'weekly') {
        const date = new Date(Date.UTC(y, m - 1, d));
        const monday = date.getTime() - ((date.getUTCDay() + 6) % 7) * 86_400_000;
        const target = new Date(monday + pick.weekday * 86_400_000);
        return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(target.getUTCDate())}`;
    }
    return iso.slice(0, 10);
};

/** First day of the month, Monday-to-Sunday week, or year containing `iso`; mirrors the backend. */
export const periodStart = (iso: string, frequency: RecurrenceFrequency): string =>
    anchorInPeriod(iso, frequency, { monthDay: 1, weekday: 0, month: 1 });

/** The same day `interval` periods later. Only for picked days, which exist in every period. */
const addPeriods = (iso: string, frequency: RecurrenceFrequency, interval: number): string => {
    const [y, m, d] = parts(iso);
    const date = frequency === 'monthly' ? new Date(Date.UTC(y, m - 1 + interval, d))
        : frequency === 'yearly' ? new Date(Date.UTC(y + interval, m - 1, d))
        : new Date(Date.UTC(y, m - 1, d + interval * (frequency === 'weekly' ? 7 : 1)));
    return date.toISOString().slice(0, 10);
};

/**
 * The next run after the owner picks a day, never in the past. `currentRun` is an existing
 * schedule's next run, whose period is kept; a new schedule starts from `today`'s period. A
 * varying date runs on the period's first day; an existing schedule still due this period
 * keeps this period's run, so the bill is not skipped.
 */
export const nextRunOn = (
    { today, currentRun, frequency, interval, pick, flexible }: {
        today: string; currentRun: string | null; frequency: RecurrenceFrequency;
        interval: number; pick: RepeatDay; flexible: boolean;
    },
): string => {
    const inPeriod = (iso: string) => flexible ? periodStart(iso, frequency) : anchorInPeriod(iso, frequency, pick);
    const earliest = flexible && currentRun ? periodStart(today, frequency) : today;
    let run = inPeriod(currentRun ?? today);
    // A monthly day of 29-31 (older schedules) must not roll into the following month.
    for (let base = periodStart(run, frequency); run < earliest;) {
        base = addPeriods(base, frequency, currentRun ? interval : 1);
        run = inPeriod(base);
    }
    return run;
};

/** The run `interval` periods after `iso`, moved to the month's last day when it is shorter; mirrors the backend. */
export const runAfter = (iso: string, frequency: RecurrenceFrequency, interval: number): string => {
    if (frequency === 'daily' || frequency === 'weekly') return addPeriods(iso, frequency, interval);
    const [, , d] = parts(iso);
    const month = addPeriods(`${iso.slice(0, 7)}-01`, frequency, interval);
    const [y, m] = parts(month);
    return `${month.slice(0, 7)}-${pad(Math.min(d, new Date(Date.UTC(y, m, 0)).getUTCDate()))}`;
};
