export type Timeframe = 'day' | 'month' | 'year';

const pad = (value: number) => String(value).padStart(2, '0');

/** Where each point sits across the plot, 0 to 1. Bars sit in the middle of equal slots. */
export const pointPositions = (times: number[], layout: 'time' | 'points' | 'bars') => {
    const count = times.length;
    if (layout === 'bars') return times.map((_, index) => (index + 0.5) / count);
    if (count < 2) return times.map(() => 0.5);
    if (layout === 'points') return times.map((_, index) => index / (count - 1));
    const span = times[count - 1] - times[0];
    return times.map(time => (time - times[0]) / span);
};

const nearest = (positions: number[], at: number) => positions.reduce(
    (best, position, index) => Math.abs(position - at) < Math.abs(positions[best] - at) ? index : best, 0);

/** First and last point of a drag, in either direction. */
export const draggedPoints = (positions: number[], a: number, b: number): [number, number] =>
    [nearest(positions, Math.min(a, b)), nearest(positions, Math.max(a, b))];

/** The calendar days that the periods `first` to `last` cover, kept inside a range already set. */
export const periodDays = (first: string, last: string, timeframe: Timeframe, from: string | null, to: string | null) => {
    let start = first, end = last;
    if (timeframe === 'year') [start, end] = [`${first}-01-01`, `${last}-12-31`];
    if (timeframe === 'month') {
        const [year, month] = last.split('-').map(Number);
        start = `${first}-01`;
        end = `${last}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`;
    }
    return { from: from && from > start ? from : start, to: to && to < end ? to : end };
};

/** Three periods or fewer say little as a line, so a zoom that close shows the next finer scale. */
export const zoomedTimeframe = (timeframe: Timeframe, periods: number): Timeframe =>
    periods > 3 || timeframe === 'day' ? timeframe : timeframe === 'year' ? 'month' : 'day';
