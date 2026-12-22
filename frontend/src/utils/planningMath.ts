import type { PocketChangeEntry, PocketRoom } from './pockets.ts';
import type { AllocationKind, MonthlyPlan, PlanAllocation, PlanPeriod } from '../types';
import { isMoneyFlow, type ConvertedEntry } from './ledgerAnalytics.ts';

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

/** An item's own cycle; items saved before per-item cycles default to the plan's. */
export const itemPeriod = (item: Pick<PlanAllocation, 'period'>, plan: Pick<MonthlyPlan, 'period'>): PlanPeriod =>
    item.period ?? plan.period;

/**
 * Share of the income base (0–100) an item takes. Fixed amounts are per the item's own period,
 * so they are converted to the plan period before dividing by the expected (manual) income.
 */
export const allocationSharePct = (
    item: Pick<PlanAllocation, 'percentage' | 'amount' | 'period'>,
    manualIncome: number | null,
    planPeriod: PlanPeriod,
): number => {
    if (item.percentage != null) return item.percentage;
    if (item.amount != null && manualIncome && manualIncome > 0) {
        return (convertPeriodAmount(item.amount, item.period ?? planPeriod, planPeriod) * 100) / manualIncome;
    }
    return 0;
};

const addDays = (iso: string, days: number) => {
    const [y, m, d] = parseIso(iso);
    return toIso(new Date(Date.UTC(y, m - 1, d + days)));
};

export type AllocationStatus =
    /** Caps */
    | 'ok' | 'warning' | 'over'
    /** Targets */
    | 'met' | 'pending' | 'behind'
    /** Every linked savings target holds its full amount, so nothing more is asked. */
    | 'full';

export interface ItemReport {
    name: string;
    kind: AllocationKind;
    period: PlanPeriod;
    sharePct: number;
    fixedAmount: number | null;
    categories: string[];
    piggyBankIds: number[];
    pocketIds: number[];
    /** The item's own cycle that contains the report date. */
    itemCycleStart: string;
    itemCycleEndExclusive: string;
    /** Budget (cap) or target earned in the item's current cycle alone. */
    cycleBudget: number;
    /**
     * Cap: unspent (positive) or overspent (negative) balance carried from earlier cycles.
     * Target: shortfall (positive) or extra savings (negative) carried from earlier cycles.
     */
    carryIn: number;
    /** Cap: what may be spent this cycle. Target: what must be saved this cycle (≥ 0). */
    available: number;
    /** Cap: spent in the linked categories. Target: how much the linked PiggyBanks' balance, or the linked pockets, changed. */
    cycleActual: number;
    /** Share of the planned size still needed (0–1); below 1 once the linked savings targets need less than a cycle's amount. */
    plannedFraction: number;
    /** Cap: available − spent (negative = over). Target: still to save this cycle (≥ 0). */
    remaining: number;
    /** Target: saved beyond everything required so far, which lowers later cycles (≥ 0). Caps: 0. */
    ahead: number;
    cumulativeBudget: number;
    cumulativeActual: number;
    utilizationPct: number | null;
    status: AllocationStatus;
}

export interface UnmappedCategorySpend {
    category: string;
    amount: number;
}

/** Expected income as a goal for one plan cycle. It never carries over and never changes a budget. */
export interface IncomeGoalReport {
    goal: number;
    received: number;
    /** Still to come; 0 once the goal is met. */
    remaining: number;
    above: number;
    /** `short`: the cycle ended below its goal. */
    status: 'met' | 'pending' | 'short';
}

export interface PlanReport {
    /** -1 when the selected date is before the plan's start date. */
    cycleIndex: number;
    cycleCount: number;
    cycleStart: string;
    cycleEndExclusive: string;
    /** Last day counted: the selected plan cycle's last day, or today if earlier. */
    asOf: string;
    cycleIncome: number;
    cycleSpending: number;
    /** Income the selected plan cycle's budgets are based on (manual expected or actual cycle income). */
    incomeBase: number;
    /** Null when the plan uses actual income or has not started. */
    incomeGoal: IncomeGoalReport | null;
    plannedPct: number;
    unplannedPct: number;
    items: ItemReport[];
    /** Caps only: what is left (negative = over) across their current cycles. */
    capRemaining: number;
    /** Targets only: still to save across their current cycles. */
    targetToGo: number;
    unmappedSpending: number;
    unmappedCategories: UnmappedCategorySpend[];
}

interface CycleFlows {
    income: number;
    spending: number;
    byCategory: Map<string, { label: string; amount: number }>;
}

const capStatus = (available: number, spent: number): AllocationStatus => {
    if (available <= 0) return spent > 0 || available < 0 ? 'over' : 'ok';
    if (spent > available) return 'over';
    if (spent >= available * 0.8) return 'warning';
    return 'ok';
};

const categoryKey = (category: string | undefined | null) => (category?.trim() || 'Uncategorized').toLowerCase();

/**
 * Report from the plan's start date through plan cycle `cycleIndex` (as of `today` when that is earlier).
 *
 * Plan cycles (the plan's period) give the income base and the cycle's income/spending totals.
 * Each item runs its own cycles (its period, counted from the same start date):
 * - cap: each cycle adds its budget, spending in the linked categories subtracts, and the
 *   balance (surplus or overspend) carries into the next cycle;
 * - target: each cycle adds its target, the change in the linked PiggyBanks' total balance (everything
 *   in minus everything out, without money moved into or out of pockets) counts as saved, or the pockets' adjustments when it follows savings
 *   pockets instead, and a shortfall or surplus carries into the next cycle.
 * - a target whose pockets all have a goal never asks for more than they still lack. Once full it asks for
 *   nothing; after the money is used it asks for the normal amount again, without a debt for what was used.
 * A percentage item's budget is its share of the income base of the plan cycle its own cycle starts in,
 * converted to the item's period.
 */
export const computePlanReport = (
    entries: ConvertedEntry[],
    plan: MonthlyPlan,
    cycleIndex: number,
    today?: string,
    pocketChanges: PocketChangeEntry[] = [],
    pocketRooms: PocketRoom[] = [],
): PlanReport => {
    const { start_date: start, period } = plan;
    const planEnd = cycleStart(start, period, Math.max(0, cycleIndex) + 1);
    const lastDay = addDays(planEnd, -1);
    const asOf = today && today < lastDay ? today : lastDay;

    const cycles: CycleFlows[] = Array.from({ length: Math.max(0, cycleIndex + 1) }, () => ({
        income: 0,
        spending: 0,
        byCategory: new Map(),
    }));
    const inPlan = cycleIndex >= 0
        ? entries.filter(entry => entry.day >= start && entry.day < planEnd)
        : [];
    for (const entry of inPlan) {
        if (!isMoneyFlow(entry)) continue;
        const flows = cycles[cycleIndexFor(start, period, entry.day)];
        if (entry.amount >= 0) {
            flows.income += entry.amount;
        } else {
            const spend = -entry.amount;
            flows.spending += spend;
            const label = entry.transaction.category?.trim() || 'Uncategorized';
            const key = categoryKey(label);
            const existing = flows.byCategory.get(key);
            if (existing) existing.amount += spend;
            else flows.byCategory.set(key, { label, amount: spend });
        }
    }

    // Both legs of a transfer share a transaction_id; remember which PiggyBanks each one touches.
    const transferBanks = new Map<string, number[]>();
    for (const entry of inPlan) {
        if (entry.transaction.type !== 'transfer') continue;
        const banks = transferBanks.get(entry.transaction.transaction_id) ?? [];
        banks.push(entry.transaction.piggy_bank_id);
        transferBanks.set(entry.transaction.transaction_id, banks);
    }
    const counted = inPlan.filter(entry => entry.day <= asOf);

    const incomeBaseOf = (flows: CycleFlows | undefined) =>
        plan.income_mode === 'manual' && plan.manual_income != null ? plan.manual_income : (flows?.income ?? 0);

    let plannedPct = 0;
    const items: ItemReport[] = plan.allocations.map(item => {
        const kind: AllocationKind = item.kind ?? 'cap';
        const ownPeriod = itemPeriod(item, plan);
        const sharePct = allocationSharePct(item, plan.manual_income, period);
        const currentIndex = cycleIndex >= 0 ? cycleIndexFor(start, ownPeriod, asOf) : -1;
        const count = currentIndex + 1;

        const budgets: number[] = [];
        const actuals: number[] = Array.from({ length: Math.max(0, count) }, () => 0);
        for (let k = 0; k < count; k += 1) {
            if (item.amount != null) {
                budgets.push(item.amount);
            } else {
                const base = incomeBaseOf(cycles[cycleIndexFor(start, period, cycleStart(start, ownPeriod, k))]);
                budgets.push((convertPeriodAmount(base, period, ownPeriod) * sharePct) / 100);
            }
        }

        if (kind === 'cap') {
            const linked = new Set(item.categories.map(categoryKey));
            for (const entry of counted) {
                if (!isMoneyFlow(entry) || entry.amount >= 0) continue;
                if (!linked.has(categoryKey(entry.transaction.category))) continue;
                actuals[cycleIndexFor(start, ownPeriod, entry.day)] += -entry.amount;
            }
        } else {
            const pockets = new Set(item.pocket_ids ?? []);
            for (const change of pocketChanges) {
                if (!pockets.has(change.pocketId) || count <= 0 || change.day < start || change.day > asOf) continue;
                actuals[cycleIndexFor(start, ownPeriod, change.day)] += change.amount;
            }
            const banks = new Set(item.piggy_bank_ids ?? []);
            // Whole PiggyBanks count only money no pocket claims: filling or using a pocket is not this target's saving.
            for (const change of pocketChanges) {
                if (!banks.has(change.piggyBankId) || count <= 0 || change.day < start || change.day > asOf) continue;
                actuals[cycleIndexFor(start, ownPeriod, change.day)] -= change.amount;
            }
            for (const entry of counted) {
                if (!banks.has(entry.transaction.piggy_bank_id)) continue;
                // Moving money between the item's own PiggyBanks saves nothing, even across currencies.
                const legs = entry.transaction.type === 'transfer'
                    ? transferBanks.get(entry.transaction.transaction_id) ?? []
                    : [];
                const internal = legs.length > 1 && legs.every(bankId => banks.has(bankId));
                if (internal) continue;
                actuals[cycleIndexFor(start, ownPeriod, entry.day)] += entry.amount;
            }
        }

        // What the linked pockets lacked at the end of `day`, or null when the item has no upper limit.
        const pocketIds = item.pocket_ids ?? [];
        const rooms = pocketIds.map(id => pocketRooms.find(room => room.pocketId === id));
        const limited = kind === 'target' && pocketIds.length > 0 && (item.piggy_bank_ids ?? []).length === 0
            && rooms.every(room => room !== undefined);
        const roomAfter = (day: string) => rooms.reduce((sum, room) => sum + Math.max(0, pocketChanges.reduce(
            (missing, change) => (change.pocketId === room?.pocketId && change.day > day ? missing + change.amount : missing),
            room?.missing ?? 0,
        )), 0);
        if (limited) {
            // Using the money for its purpose is not un-saving, so only days that added money count.
            const byDay = new Map<string, number>();
            for (const change of pocketChanges) {
                if (!pocketIds.includes(change.pocketId) || count <= 0 || change.day < start || change.day > asOf) continue;
                byDay.set(change.day, (byDay.get(change.day) ?? 0) + change.amount);
            }
            actuals.fill(0);
            for (const [day, amount] of byDay) actuals[cycleIndexFor(start, ownPeriod, day)] += Math.max(0, amount);
        }

        const cumulativeBudget = budgets.reduce((sum, value) => sum + value, 0);
        const cumulativeActual = actuals.reduce((sum, value) => sum + value, 0);
        const cycleBudget = count > 0 ? budgets[count - 1] : 0;
        const cycleActual = count > 0 ? actuals[count - 1] : 0;

        let carryIn: number;
        let available: number;
        let remaining: number;
        let ahead = 0;
        let status: AllocationStatus;
        let plannedFraction = 1;
        if (kind === 'cap') {
            carryIn = (cumulativeBudget - cycleBudget) - (cumulativeActual - cycleActual);
            available = carryIn + cycleBudget;
            remaining = available - cycleActual;
            status = count > 0 ? capStatus(available, cycleActual) : 'ok';
        } else if (limited) {
            let carry = 0;
            carryIn = 0;
            let room = roomAfter(asOf);
            for (let k = 0; k < count; k += 1) {
                carryIn = carry;
                room = roomAfter(k === count - 1 ? asOf : addDays(cycleStart(start, ownPeriod, k + 1), -1));
                carry = room <= 0.005 ? 0 : Math.min(room, carry + budgets[k] - actuals[k]);
            }
            const lacking = room + cycleActual;
            available = Math.min(lacking, Math.max(0, carryIn + cycleBudget));
            const balance = carryIn + cycleBudget - cycleActual;
            remaining = Math.min(room, Math.max(0, balance));
            ahead = Math.max(0, -balance);
            const full = room <= 0.005;
            status = full ? 'full' : count <= 0 ? 'pending' : remaining <= 0.005 ? 'met' : carryIn > 0.005 ? 'behind' : 'pending';
            // Before the plan runs there is no cycle income yet; use the expected income instead.
            const size = count > 0 ? cycleBudget : item.amount
                ?? (convertPeriodAmount(plan.manual_income ?? 0, period, ownPeriod) * sharePct) / 100;
            plannedFraction = size > 0 ? Math.min(1, lacking / size) : full ? 0 : 1;
        } else {
            carryIn = (cumulativeBudget - cycleBudget) - (cumulativeActual - cycleActual);
            available = Math.max(0, carryIn + cycleBudget);
            // Measured on the totals, so taking savings back out uses up the surplus first.
            const balance = cumulativeBudget - cumulativeActual;
            remaining = Math.max(0, balance);
            ahead = Math.max(0, -balance);
            status = count <= 0 ? 'pending' : balance <= 0.005 ? 'met' : carryIn > 0.005 ? 'behind' : 'pending';
        }

        plannedPct += sharePct * plannedFraction;
        const ownStart = cycleStart(start, ownPeriod, Math.max(0, currentIndex));
        return {
            name: item.name,
            kind,
            period: ownPeriod,
            sharePct: round2(sharePct),
            fixedAmount: item.amount,
            categories: item.categories,
            piggyBankIds: item.piggy_bank_ids ?? [],
            pocketIds: item.pocket_ids ?? [],
            itemCycleStart: ownStart,
            itemCycleEndExclusive: cycleStart(start, ownPeriod, Math.max(0, currentIndex) + 1),
            cycleBudget: round2(cycleBudget),
            carryIn: round2(carryIn),
            available: round2(available),
            cycleActual: round2(cycleActual),
            plannedFraction,
            remaining: round2(remaining),
            ahead: round2(ahead),
            cumulativeBudget: round2(cumulativeBudget),
            cumulativeActual: round2(cumulativeActual),
            utilizationPct: available > 0 ? round2((cycleActual / available) * 100) : null,
            status,
        };
    });

    const current = cycleIndex >= 0 ? cycles[cycleIndex] : undefined;
    const mapped = new Set(plan.allocations
        .filter(item => (item.kind ?? 'cap') === 'cap')
        .flatMap(item => item.categories.map(categoryKey)));
    const unmappedCategories: UnmappedCategorySpend[] = [];
    let unmappedSpending = 0;
    for (const [key, item] of current?.byCategory ?? []) {
        if (mapped.has(key)) continue;
        const amount = round2(item.amount);
        unmappedSpending += amount;
        unmappedCategories.push({ category: item.label, amount });
    }
    unmappedCategories.sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));

    let incomeGoal: IncomeGoalReport | null = null;
    if (current && plan.income_mode === 'manual' && plan.manual_income != null) {
        const currentStart = cycleStart(start, period, cycleIndex);
        const received = round2(counted.reduce((sum, entry) => (
            isMoneyFlow(entry) && entry.amount > 0 && entry.day >= currentStart ? sum + entry.amount : sum
        ), 0));
        const goal = plan.manual_income;
        const ended = today !== undefined && today >= planEnd;
        incomeGoal = {
            goal,
            received,
            remaining: round2(Math.max(0, goal - received)),
            above: round2(Math.max(0, received - goal)),
            status: received >= goal ? 'met' : ended ? 'short' : 'pending',
        };
    }

    const caps = items.filter(item => item.kind === 'cap');
    const targets = items.filter(item => item.kind === 'target');
    return {
        cycleIndex,
        cycleCount: cycles.length,
        cycleStart: cycleStart(start, period, Math.max(0, cycleIndex)),
        cycleEndExclusive: planEnd,
        asOf,
        cycleIncome: round2(current?.income ?? 0),
        cycleSpending: round2(current?.spending ?? 0),
        incomeBase: round2(current ? incomeBaseOf(current) : (plan.manual_income ?? 0)),
        incomeGoal,
        plannedPct: round2(plannedPct),
        unplannedPct: round2(Math.max(0, 100 - plannedPct)),
        items,
        capRemaining: round2(caps.reduce((sum, item) => sum + item.remaining, 0)),
        targetToGo: round2(targets.reduce((sum, item) => sum + item.remaining, 0)),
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
 * `incomeBase` is per plan period; every item's amount is converted to `displayPeriod`.
 */
export const buildPlanPieSlices = (
    plan: MonthlyPlan,
    incomeBase: number,
    displayPeriod: PlanPeriod,
    /** From the report, in plan order: full or nearly full targets take a smaller slice or none. */
    plannedFractions: number[] = [],
): PlanPieSlice[] => {
    const slices: PlanPieSlice[] = [];
    let totalPct = 0;
    plan.allocations.forEach((item, index) => {
        const fraction = plannedFractions[index] ?? 1;
        const sharePct = allocationSharePct(item, plan.manual_income, plan.period) * fraction;
        if (sharePct <= 0) return;
        totalPct += sharePct;
        const perPlanPeriod = item.amount != null
            ? convertPeriodAmount(item.amount, itemPeriod(item, plan), plan.period) * fraction
            : (incomeBase * sharePct) / 100;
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
