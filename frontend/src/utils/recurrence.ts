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
