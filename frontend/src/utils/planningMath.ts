import type { MonthlyPlan, PlanAllocation, PlanPeriod } from '../types';
import { isMoneyFlow, type ConvertedEntry } from './ledgerAnalytics.ts';

export type AllocationStatus = 'ok' | 'warning' | 'over';

export const PLAN_PERIODS: PlanPeriod[] = ['daily', 'weekly', 'monthly', 'yearly'];

export const PERIOD_LABELS: Record<PlanPeriod, string> = {
    daily: 'Daily',
    weekly: 'Weekly',
    monthly: 'Monthly',
    yearly: 'Yearly',
};

/** Singular noun for "per …" labels. */
export const PERIOD_UNITS: Record<PlanPeriod, string> = {
    daily: 'day',
    weekly: 'week',
    monthly: 'month',
    yearly: 'year',
};

/**
 * Periods per year used for every conversion: 1 year = 12 months = 365 days, 1 week = 7 days.
 * Amounts are converted through their yearly total, so e.g. monthly → weekly is × 12 ÷ (365 / 7).
 */
export const PERIODS_PER_YEAR: Record<PlanPeriod, number> = {
    daily: 365,
    weekly: 365 / 7,
    monthly: 12,
    yearly: 1,
};

const round2 = (value: number) => Math.round(value * 100) / 100;

export const convertPeriodAmount = (amount: number, from: PlanPeriod, to: PlanPeriod): number =>
    (amount * PERIODS_PER_YEAR[from]) / PERIODS_PER_YEAR[to];

const pad = (value: number) => String(value).padStart(2, '0');
const toIso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parseIso = (iso: string) => iso.slice(0, 10).split('-').map(Number) as [number, number, number];
const daysInMonth = (year: number, monthIndex: number) => new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
const dayNumber = (iso: string) => {
    const [y, m, d] = parseIso(iso);
    return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
};

/**
 * Start (`YYYY-MM-DD`) of cycle `index` of a plan that starts on `start`.
 * Monthly and yearly cycles keep the start's day of month, clamped to shorter months
 * (a plan starting on the 31st uses Feb 28/29), always measured from the original start.
 */
export const cycleStart = (start: string, period: PlanPeriod, index: number): string => {
    const [y, m, d] = parseIso(start);
    switch (period) {
        case 'daily':
        case 'weekly': {
            const step = period === 'daily' ? 1 : 7;
            return toIso(new Date(Date.UTC(y, m - 1, d + step * index)));
        }
        case 'monthly': {
            const total = (m - 1) + index;
            const year = y + Math.floor(total / 12);
            const month = ((total % 12) + 12) % 12;
            return toIso(new Date(Date.UTC(year, month, Math.min(d, daysInMonth(year, month)))));
        }
        case 'yearly': {
            const year = y + index;
            return toIso(new Date(Date.UTC(year, m - 1, Math.min(d, daysInMonth(year, m - 1)))));
        }
    }
};

/** Index of the cycle containing `isoDate` (-1 when the date is before the plan starts). */
export const cycleIndexFor = (start: string, period: PlanPeriod, isoDate: string): number => {
    const date = isoDate.slice(0, 10);
    if (date < start) return -1;
    let index: number;
    if (period === 'daily' || period === 'weekly') {
        index = Math.floor((dayNumber(date) - dayNumber(start)) / (period === 'daily' ? 1 : 7));
    } else {
        const [sy, sm] = parseIso(start);
        const [dy, dm] = parseIso(date);
        index = period === 'monthly' ? (dy - sy) * 12 + (dm - sm) : dy - sy;
    }
    // Month/year estimates can be one ahead when the day of month has not been reached yet.
    while (index > 0 && cycleStart(start, period, index) > date) index -= 1;
    while (cycleStart(start, period, index + 1) <= date) index += 1;
    return index;
};

/** Share of the income base (0–100) an item takes; fixed amounts are divided by the manual income. */
export const allocationSharePct = (
    item: Pick<PlanAllocation, 'percentage' | 'amount'>,
    manualIncome: number | null,
): number => {
    if (item.percentage != null) return item.percentage;
    if (item.amount != null && manualIncome && manualIncome > 0) return (item.amount * 100) / manualIncome;
    return 0;
};

export interface ItemReport {
    name: string;
    sharePct: number;
    fixedAmount: number | null;
    categories: string[];
    /** Budget earned in the selected cycle alone. */
    cycleBudget: number;
    /** Unspent (positive) or overspent (negative) balance carried in from earlier cycles. */
    carryIn: number;
    /** carryIn + cycleBudget: what may be spent in the selected cycle. */
    available: number;
    cycleSpent: number;
    /** available − cycleSpent; equals cumulativeBudget − cumulativeSpent. */
    remaining: number;
    cumulativeBudget: number;
    cumulativeSpent: number;
    utilizationPct: number | null;
    status: AllocationStatus;
}

export interface UnmappedCategorySpend {
    category: string;
    amount: number;
}

export interface PlanReport {
    /** -1 when the selected date is before the plan's start date. */
    cycleIndex: number;
    cycleCount: number;
    cycleStart: string;
    cycleEndExclusive: string;
    cycleIncome: number;
    cycleSpending: number;
    /** Income the selected cycle's budgets are based on (manual expected or actual cycle income). */
    incomeBase: number;
    plannedPct: number;
    unplannedPct: number;
    items: ItemReport[];
    totalBudget: number;
    totalSpent: number;
    totalRemaining: number;
    unmappedSpending: number;
    unmappedCategories: UnmappedCategorySpend[];
}

interface CycleFlows {
    income: number;
    spending: number;
    byCategory: Map<string, { label: string; amount: number }>;
}

const statusFor = (available: number, spent: number): AllocationStatus => {
    if (available <= 0) return spent > 0 || available < 0 ? 'over' : 'ok';
    if (spent > available) return 'over';
    if (spent >= available * 0.8) return 'warning';
    return 'ok';
};

/**
 * Cumulative budget report from the plan's start date through cycle `cycleIndex`.
 * Every item is a cap: each cycle adds its budget, spending in the item's categories
 * subtracts, and the balance (surplus or overspend) carries into the next cycle.
 */
export const computePlanReport = (
    entries: ConvertedEntry[],
    plan: MonthlyPlan,
    cycleIndex: number,
): PlanReport => {
    const { start_date: start, period } = plan;
    const cycles: CycleFlows[] = Array.from({ length: Math.max(0, cycleIndex + 1) }, () => ({
        income: 0,
        spending: 0,
        byCategory: new Map(),
    }));

    if (cycleIndex >= 0) {
        const end = cycleStart(start, period, cycleIndex + 1);
        for (const entry of entries) {
            if (entry.day < start || entry.day >= end) continue;
            if (!isMoneyFlow(entry)) continue;
            const flows = cycles[cycleIndexFor(start, period, entry.day)];
            if (entry.amount >= 0) {
                flows.income += entry.amount;
            } else {
                const spend = -entry.amount;
                flows.spending += spend;
                const label = entry.transaction.category?.trim() || 'Uncategorized';
                const key = label.toLowerCase();
                const existing = flows.byCategory.get(key);
                if (existing) existing.amount += spend;
                else flows.byCategory.set(key, { label, amount: spend });
            }
        }
    }

    const incomeBaseOf = (flows: CycleFlows) =>
        plan.income_mode === 'manual' && plan.manual_income != null ? plan.manual_income : flows.income;
    const spentIn = (flows: CycleFlows, categories: string[]) =>
        categories.reduce((sum, cat) => sum + (flows.byCategory.get(cat.trim().toLowerCase())?.amount ?? 0), 0);

    let plannedPct = 0;
    const items: ItemReport[] = plan.allocations.map(item => {
        const sharePct = allocationSharePct(item, plan.manual_income);
        plannedPct += sharePct;
        let cumulativeBudget = 0;
        let cumulativeSpent = 0;
        let cycleBudget = 0;
        let cycleSpent = 0;
        cycles.forEach((flows, index) => {
            const budget = item.amount != null ? item.amount : (incomeBaseOf(flows) * sharePct) / 100;
            const spent = spentIn(flows, item.categories);
            cumulativeBudget += budget;
            cumulativeSpent += spent;
            if (index === cycleIndex) {
                cycleBudget = budget;
                cycleSpent = spent;
            }
        });
        const carryIn = (cumulativeBudget - cycleBudget) - (cumulativeSpent - cycleSpent);
        const available = carryIn + cycleBudget;
        const remaining = available - cycleSpent;
        return {
            name: item.name,
            sharePct: round2(sharePct),
            fixedAmount: item.amount,
            categories: item.categories,
            cycleBudget: round2(cycleBudget),
            carryIn: round2(carryIn),
            available: round2(available),
            cycleSpent: round2(cycleSpent),
            remaining: round2(remaining),
            cumulativeBudget: round2(cumulativeBudget),
            cumulativeSpent: round2(cumulativeSpent),
            utilizationPct: available > 0 ? round2((cycleSpent / available) * 100) : null,
            status: cycleIndex >= 0 ? statusFor(available, cycleSpent) : 'ok',
        };
    });

    const current = cycleIndex >= 0 ? cycles[cycleIndex] : null;
    const mapped = new Set(plan.allocations.flatMap(item => item.categories.map(cat => cat.trim().toLowerCase())));
    const unmappedCategories: UnmappedCategorySpend[] = [];
    let unmappedSpending = 0;
    for (const [key, item] of current?.byCategory ?? []) {
        if (mapped.has(key)) continue;
        const amount = round2(item.amount);
        unmappedSpending += amount;
        unmappedCategories.push({ category: item.label, amount });
    }
    unmappedCategories.sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));

    const roundedPlanned = round2(plannedPct);
    return {
        cycleIndex,
        cycleCount: cycles.length,
        cycleStart: cycleStart(start, period, Math.max(0, cycleIndex)),
        cycleEndExclusive: cycleStart(start, period, Math.max(0, cycleIndex) + 1),
        cycleIncome: round2(current?.income ?? 0),
        cycleSpending: round2(current?.spending ?? 0),
        incomeBase: round2(current ? incomeBaseOf(current) : (plan.manual_income ?? 0)),
        plannedPct: roundedPlanned,
        unplannedPct: round2(Math.max(0, 100 - plannedPct)),
        items,
        totalBudget: round2(items.reduce((sum, item) => sum + item.cumulativeBudget, 0)),
        totalSpent: round2(items.reduce((sum, item) => sum + item.cumulativeSpent, 0)),
        totalRemaining: round2(items.reduce((sum, item) => sum + item.remaining, 0)),
        unmappedSpending: round2(unmappedSpending),
        unmappedCategories,
    };
};

export interface PlanPieSlice {
    key: string;
    name: string;
    isUnplanned: boolean;
    sharePct: number;
    /** Planned amount converted to the display period. */
    amount: number;
}

/**
 * Planned shares (not actual spending) for the pie chart, plus an "Unplanned" remainder.
 * `incomeBase` is per plan period; amounts are converted to `displayPeriod`.
 */
export const buildPlanPieSlices = (
    plan: MonthlyPlan,
    incomeBase: number,
    displayPeriod: PlanPeriod,
): PlanPieSlice[] => {
    const slices: PlanPieSlice[] = [];
    let totalPct = 0;
    plan.allocations.forEach((item, index) => {
        const sharePct = allocationSharePct(item, plan.manual_income);
        if (sharePct <= 0) return;
        totalPct += sharePct;
        const perPlanPeriod = item.amount != null ? item.amount : (incomeBase * sharePct) / 100;
        slices.push({
            key: `item-${index}`,
            name: item.name,
            isUnplanned: false,
            sharePct: round2(sharePct),
            amount: round2(convertPeriodAmount(perPlanPeriod, plan.period, displayPeriod)),
        });
    });
    const unplannedPct = 100 - totalPct;
    if (unplannedPct > 0.005) {
        slices.push({
            key: 'unplanned',
            name: 'Unplanned',
            isUnplanned: true,
            sharePct: round2(unplannedPct),
            amount: round2(convertPeriodAmount((incomeBase * unplannedPct) / 100, plan.period, displayPeriod)),
        });
    }
    return slices;
};
