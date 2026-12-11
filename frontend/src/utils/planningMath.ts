import type { MonthlyPlan } from '../types';
import { isMoneyFlow, type ConvertedEntry } from './ledgerAnalytics.ts';

export type AllocationStatus = 'ok' | 'warning' | 'over';

export interface AllocationProgress {
    name: string;
    percentage: number;
    categories: string[];
    budgetAmount: number;
    spentAmount: number;
    remainingAmount: number;
    utilizationPct: number | null;
    status: AllocationStatus;
}

export interface UnmappedCategorySpend {
    category: string;
    amount: number;
}

export interface MonthlyPlanProgress {
    monthKey: string;
    actualIncome: number;
    actualSpending: number;
    actualSavings: number;
    savingsRatePct: number | null;
    incomeBase: number;
    savingsTargetPct: number;
    savingsTargetAmount: number;
    savingsGap: number;
    totalAllocatedPct: number;
    unallocatedPct: number;
    totalPlannedSpending: number;
    allocations: AllocationProgress[];
    unmappedSpending: number;
    unmappedCategories: UnmappedCategorySpend[];
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export const computeMonthlyPlanProgress = (
    entries: ConvertedEntry[],
    monthKey: string,
    plan: MonthlyPlan,
): MonthlyPlanProgress => {
    let actualIncome = 0;
    let actualSpending = 0;
    const categoryTotals = new Map<string, { label: string; amount: number }>();

    for (const entry of entries) {
        if (entry.day.slice(0, 7) !== monthKey) continue;
        if (!isMoneyFlow(entry)) continue;

        if (entry.amount >= 0) {
            actualIncome += entry.amount;
        } else {
            const spend = -entry.amount;
            actualSpending += spend;
            const category = entry.transaction.category?.trim() || 'Uncategorized';
            const key = category.toLowerCase();
            const existing = categoryTotals.get(key);
            if (existing) {
                existing.amount += spend;
            } else {
                categoryTotals.set(key, { label: category, amount: spend });
            }
        }
    }

    const actualSavings = actualIncome - actualSpending;
    const savingsRatePct = actualIncome > 0 ? round2((actualSavings / actualIncome) * 100) : null;
    const incomeBase = plan.income_mode === 'manual' && plan.manual_income != null
        ? plan.manual_income
        : actualIncome;

    const savingsTargetAmount = round2((incomeBase * plan.savings_target_pct) / 100);
    const savingsGap = round2(actualSavings - savingsTargetAmount);

    const mappedCategoryKeys = new Set<string>();
    let totalAllocatedPct = 0;
    let totalPlannedSpending = 0;

    const allocations: AllocationProgress[] = plan.allocations.map(bucket => {
        totalAllocatedPct += bucket.percentage;
        const budgetAmount = round2((incomeBase * bucket.percentage) / 100);
        totalPlannedSpending += budgetAmount;

        let spentAmount = 0;
        for (const cat of bucket.categories) {
            const key = cat.trim().toLowerCase();
            if (!key) continue;
            mappedCategoryKeys.add(key);
            spentAmount += categoryTotals.get(key)?.amount ?? 0;
        }
        spentAmount = round2(spentAmount);
        const remainingAmount = round2(budgetAmount - spentAmount);
        const utilizationPct = budgetAmount > 0
            ? round2((spentAmount / budgetAmount) * 100)
            : spentAmount > 0
                ? 100
                : null;

        let status: AllocationStatus = 'ok';
        if (budgetAmount > 0) {
            if (spentAmount > budgetAmount) status = 'over';
            else if (spentAmount >= budgetAmount * 0.8) status = 'warning';
        } else if (spentAmount > 0) {
            status = 'over';
        }

        return {
            name: bucket.name,
            percentage: bucket.percentage,
            categories: bucket.categories,
            budgetAmount,
            spentAmount,
            remainingAmount,
            utilizationPct,
            status,
        };
    });

    const unmappedCategories: UnmappedCategorySpend[] = [];
    let unmappedSpending = 0;
    for (const [key, item] of categoryTotals.entries()) {
        if (!mappedCategoryKeys.has(key)) {
            const amount = round2(item.amount);
            unmappedSpending += amount;
            unmappedCategories.push({ category: item.label, amount });
        }
    }
    unmappedCategories.sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));

    const totalPct = round2(plan.savings_target_pct + totalAllocatedPct);
    const unallocatedPct = round2(Math.max(0, 100 - totalPct));

    return {
        monthKey,
        actualIncome: round2(actualIncome),
        actualSpending: round2(actualSpending),
        actualSavings: round2(actualSavings),
        savingsRatePct,
        incomeBase: round2(incomeBase),
        savingsTargetPct: plan.savings_target_pct,
        savingsTargetAmount,
        savingsGap,
        totalAllocatedPct: round2(totalAllocatedPct),
        unallocatedPct,
        totalPlannedSpending: round2(totalPlannedSpending),
        allocations,
        unmappedSpending: round2(unmappedSpending),
        unmappedCategories,
    };
};
