import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, NotebookPen, Pencil, Plus, Sparkles, Target, Trash2 } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { useRates } from '../context/useRates';
import { useLedgerEntries } from '../context/useLedgerEntries';
import { authApi } from '../api/auth';
import { categoriesApi } from '../api/categories';
import { getApiError } from '../api/client';
import { planningApi } from '../api/planning';
import type { IncomeMode, MonthlyPlan, MonthlyPlanPayload } from '../types';
import { convertLedger } from '../utils/ledgerAnalytics';
import { computeMonthlyPlanProgress } from '../utils/planningMath';
import { asDateFormat, formatMonth, todayIsoDate } from '../utils/dates';
import { formatMoney } from '../utils/money';
import { displayCurrencyOptions } from '../utils/currency';
import { ThemedSelect } from '../components/ThemedSelect';
import { FloatingTools } from '../components/FloatingTools';

interface DraftAllocation {
    key: string;
    name: string;
    percentage: string;
    categories: string[];
    customCategory: string;
}

const shiftMonthKey = (monthKey: string, delta: number): string => {
    const [yearStr, monthStr] = monthKey.split('-');
    const year = Number(yearStr);
    const month = Number(monthStr);
    const d = new Date(Date.UTC(year, month - 1 + delta, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

const makeDraftKey = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const toDraftAllocations = (plan: MonthlyPlan): DraftAllocation[] =>
    plan.allocations.map((bucket) => ({
        key: makeDraftKey(),
        name: bucket.name,
        percentage: String(bucket.percentage),
        categories: [...bucket.categories],
        customCategory: '',
    }));

const DEFAULT_PLAN: MonthlyPlan = {
    exists: false,
    income_mode: 'actual',
    manual_income: null,
    savings_target_pct: 20,
    allocations: [],
    updated_at: null,
};

export const Planning = () => {
    const { user, updateUser } = useAuth();
    const { rates, isLoading: ratesLoading } = useRates();
    const { banks, entries, loading: ledgerLoading, error: ledgerError } = useLedgerEntries();

    const [monthKey, setMonthKey] = useState(() => todayIsoDate().slice(0, 7));
    const [plan, setPlan] = useState<MonthlyPlan>(DEFAULT_PLAN);
    const [planLoading, setPlanLoading] = useState(true);
    const [planError, setPlanError] = useState('');
    const [savedCategories, setSavedCategories] = useState<string[]>([]);

    const [editing, setEditing] = useState(false);
    const [incomeMode, setIncomeMode] = useState<IncomeMode>('actual');
    const [manualIncomeInput, setManualIncomeInput] = useState('');
    const [savingsTargetInput, setSavingsTargetInput] = useState('20');
    const [draftAllocations, setDraftAllocations] = useState<DraftAllocation[]>([]);
    const [saving, setSaving] = useState(false);
    const [saveMessage, setSaveMessage] = useState('');
    const [saveError, setSaveError] = useState('');
    const [enabling, setEnabling] = useState(false);

    const dateFormat = asDateFormat(user?.date_format);
    const displayCurrency = user?.display_currency ?? 'NTD';
    const hidden = user?.net_worth_hidden ?? false;
    const isEnabled = Boolean(user?.monthly_planning_enabled);

    const syncDraftFromPlan = (loadedPlan: MonthlyPlan) => {
        setIncomeMode(loadedPlan.income_mode);
        setManualIncomeInput(loadedPlan.manual_income != null ? String(loadedPlan.manual_income) : '');
        setSavingsTargetInput(String(loadedPlan.savings_target_pct));
        setDraftAllocations(toDraftAllocations(loadedPlan));
    };

    useEffect(() => {
        if (!isEnabled) {
            setPlanLoading(false);
            return;
        }
        let active = true;
        setPlanLoading(true);
        setPlanError('');
        Promise.all([planningApi.getPlan(), categoriesApi.list()])
            .then(([loadedPlan, cats]) => {
                if (!active) return;
                setPlan(loadedPlan);
                syncDraftFromPlan(loadedPlan);
                setEditing(!loadedPlan.exists);
                setSavedCategories(cats.map(cat => cat.name));
            })
            .catch(err => {
                if (active) setPlanError(getApiError(err, 'Could not load monthly plan.'));
            })
            .finally(() => {
                if (active) setPlanLoading(false);
            });
        return () => { active = false; };
    }, [isEnabled]);

    const { converted, missing } = useMemo(
        () => convertLedger(entries, displayCurrency, rates),
        [entries, displayCurrency, rates],
    );

    const progress = useMemo(
        () => computeMonthlyPlanProgress(converted, monthKey, plan),
        [converted, monthKey, plan],
    );

    const availableCategories = useMemo(() => {
        const seen = new Map<string, string>();
        const add = (name?: string | null) => {
            const trimmed = name?.trim();
            if (!trimmed) return;
            const key = trimmed.toLowerCase();
            if (!seen.has(key)) seen.set(key, trimmed);
        };
        savedCategories.forEach(add);
        entries.forEach(item => {
            if (item.transaction.type !== 'transfer') {
                add(item.transaction.category || 'Uncategorized');
            }
        });
        draftAllocations.forEach(bucket => bucket.categories.forEach(add));
        return [...seen.values()].sort((a, b) => a.localeCompare(b));
    }, [savedCategories, entries, draftAllocations]);

    const handleEnableModule = async () => {
        setEnabling(true);
        try {
            updateUser(await authApi.updateFeatureFlags({ monthly_planning_enabled: true }));
        } catch (err) {
            setPlanError(getApiError(err, 'Could not enable Monthly Planning.'));
        } finally {
            setEnabling(false);
        }
    };

    const money = (value: number) => (hidden ? '****' : formatMoney(value, displayCurrency));

    const draftSavingsPct = Number(savingsTargetInput);
    const draftBucketsPct = draftAllocations.reduce((sum, item) => {
        const pct = Number(item.percentage);
        return sum + (Number.isFinite(pct) && pct > 0 ? pct : 0);
    }, 0);
    const draftTotalPct = Math.round(((Number.isFinite(draftSavingsPct) && draftSavingsPct > 0 ? draftSavingsPct : 0) + draftBucketsPct) * 100) / 100;

    const addBucket = () => {
        setDraftAllocations(current => [
            ...current,
            { key: makeDraftKey(), name: '', percentage: '', categories: [], customCategory: '' },
        ]);
    };

    const removeBucket = (key: string) => {
        setDraftAllocations(current => current.filter(item => item.key !== key));
    };

    const updateBucket = (key: string, patch: Partial<DraftAllocation>) => {
        setDraftAllocations(current => current.map(item => (item.key === key ? { ...item, ...patch } : item)));
    };

    const toggleCategoryForBucket = (key: string, category: string) => {
        setDraftAllocations(current => current.map(item => {
            if (item.key !== key) return item;
            const lower = category.toLowerCase();
            const exists = item.categories.some(c => c.toLowerCase() === lower);
            return {
                ...item,
                categories: exists
                    ? item.categories.filter(c => c.toLowerCase() !== lower)
                    : [...item.categories, category],
            };
        }));
    };

    const addCustomCategoryToBucket = (key: string) => {
        const bucket = draftAllocations.find(item => item.key === key);
        if (!bucket) return;
        const trimmed = bucket.customCategory.trim();
        if (!trimmed) return;
        const lower = trimmed.toLowerCase();
        const takenElsewhere = draftAllocations.some(
            other => other.key !== key && other.categories.some(cat => cat.toLowerCase() === lower),
        );
        if (takenElsewhere) {
            setSaveError(`Category "${trimmed}" is already assigned to another bucket.`);
            return;
        }
        setSaveError('');
        const alreadyInBucket = bucket.categories.some(cat => cat.toLowerCase() === lower);
        updateBucket(key, {
            categories: alreadyInBucket ? bucket.categories : [...bucket.categories, trimmed],
            customCategory: '',
        });
    };

    const applyStarter503020 = () => {
        const findMatches = (keywords: string[]) =>
            availableCategories.filter(cat =>
                keywords.some(kw => cat.toLowerCase().includes(kw)),
            );
        const essentialsCats = findMatches(['food', 'rent', 'housing', 'grocer', 'utilit', 'transport', 'health', 'medical', 'bill']);
        const essentialsSet = new Set(essentialsCats.map(c => c.toLowerCase()));
        const lifestyleCats = findMatches(['entertain', 'shop', 'travel', 'hobby', 'dining', 'cafe', 'coffee', 'sub'])
            .filter(cat => !essentialsSet.has(cat.toLowerCase()));

        setSavingsTargetInput('20');
        setDraftAllocations([
            {
                key: makeDraftKey(),
                name: 'Essentials',
                percentage: '50',
                categories: essentialsCats,
                customCategory: '',
            },
            {
                key: makeDraftKey(),
                name: 'Lifestyle',
                percentage: '30',
                categories: lifestyleCats,
                customCategory: '',
            },
        ]);
        setSaveError('');
        setSaveMessage('');
    };

    const handleSavePlan = async (event: React.FormEvent) => {
        event.preventDefault();
        setSaveError('');
        setSaveMessage('');

        const savingsPct = Number(savingsTargetInput);
        if (!Number.isFinite(savingsPct) || savingsPct < 0 || savingsPct > 100) {
            setSaveError('Savings target percentage must be between 0 and 100.');
            return;
        }

        let manualIncome: number | null = null;
        if (incomeMode === 'manual') {
            const parsed = Number(manualIncomeInput);
            if (!Number.isFinite(parsed) || parsed <= 0) {
                setSaveError('Enter a positive monthly expected income.');
                return;
            }
            manualIncome = parsed;
        }

        const parsedAllocations: MonthlyPlanPayload['allocations'] = [];
        for (const item of draftAllocations) {
            const trimmedName = item.name.trim();
            const pct = Number(item.percentage);
            if (!trimmedName) {
                setSaveError('Every allocation bucket needs a name.');
                return;
            }
            if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
                setSaveError(`Bucket "${trimmedName}" needs a percentage greater than 0 and up to 100.`);
                return;
            }
            parsedAllocations.push({
                name: trimmedName,
                percentage: pct,
                categories: item.categories,
            });
        }

        if (draftTotalPct > 100) {
            setSaveError('Savings target plus allocation percentages cannot exceed 100%.');
            return;
        }

        setSaving(true);
        try {
            const saved = await planningApi.savePlan({
                income_mode: incomeMode,
                manual_income: manualIncome,
                savings_target_pct: savingsPct,
                allocations: parsedAllocations,
            });
            setPlan(saved);
            syncDraftFromPlan(saved);
            setEditing(false);
            setSaveMessage('Monthly plan saved.');
        } catch (err) {
            setSaveError(getApiError(err, 'Could not save monthly plan.'));
        } finally {
            setSaving(false);
        }
    };

    const savingsBarPct = progress.savingsTargetAmount > 0
        ? Math.max(0, Math.min(100, (progress.actualSavings / progress.savingsTargetAmount) * 100))
        : progress.actualSavings > 0
            ? 100
            : 0;

    return (
        <main className="container page-layout-container with-floating-tools animate-fade-in planning-page">
            <header className="reports-header">
                <div>
                    <Link to="/" className="text-accent-primary">← Back</Link>
                    <h1 className="dashboard-title">Monthly Planning</h1>
                    <p className="text-text-secondary">
                        Plan how each month&apos;s income is divided between savings and spending buckets.
                    </p>
                </div>
                <div className="planning-header-controls">
                    {isEnabled && (
                        <div className="planning-month-switcher" role="group" aria-label="Select planning month">
                            <button
                                type="button"
                                className="btn btn-secondary"
                                aria-label="Previous month"
                                onClick={() => setMonthKey(current => shiftMonthKey(current, -1))}
                            >
                                <ChevronLeft size={16} aria-hidden="true" />
                            </button>
                            <span className="planning-month-label">{formatMonth(monthKey, dateFormat)}</span>
                            <button
                                type="button"
                                className="btn btn-secondary"
                                aria-label="Next month"
                                onClick={() => setMonthKey(current => shiftMonthKey(current, 1))}
                            >
                                <ChevronRight size={16} aria-hidden="true" />
                            </button>
                        </div>
                    )}
                    <ThemedSelect
                        ariaLabel="Planning display currency"
                        className="analytics-select"
                        value={displayCurrency}
                        onChange={async value => {
                            try { updateUser(await authApi.updateDisplayCurrency(value)); }
                            catch (err) { console.error(err); }
                        }}
                        options={displayCurrencyOptions(banks.map(bank => bank.currency), displayCurrency)}
                    />
                    {user?.finance_notes_enabled && (
                        <Link to="/notes" className="btn btn-secondary">
                            <NotebookPen size={16} aria-hidden="true" /> Finance Notes
                        </Link>
                    )}
                </div>
            </header>

            {!isEnabled ? (
                <section className="glass-panel p-8 planning-disabled-card">
                    <Target size={28} className="text-accent-primary mb-3" aria-hidden="true" />
                    <h2 className="text-xl font-bold mb-2">Monthly Planning is turned off</h2>
                    <p className="text-text-secondary mb-6">
                        Enable this optional module to allocate percentages of your monthly income toward savings targets and spending categories.
                    </p>
                    {planError && <p className="text-danger mb-4" role="alert">{planError}</p>}
                    <div className="flex flex-wrap gap-3">
                        <button type="button" className="btn btn-primary" disabled={enabling} onClick={handleEnableModule}>
                            {enabling ? 'Enabling...' : 'Enable Monthly Planning'}
                        </button>
                        <Link to="/settings" className="btn btn-secondary">Open Settings</Link>
                    </div>
                </section>
            ) : (planLoading || ledgerLoading || ratesLoading) ? (
                <p className="text-muted">Loading monthly plan…</p>
            ) : (planError || ledgerError) ? (
                <p className="text-danger" role="alert">{planError || ledgerError}</p>
            ) : (
                <>
                    {missing.length > 0 && (
                        <p className="text-danger mb-4" role="alert">
                            Rate needed for {missing.join(', ')}. <Link to="/settings">Open Settings</Link>
                        </p>
                    )}

                    {saveMessage && <p className="mb-4 text-success" role="status">{saveMessage}</p>}

                    <section className="planning-kpi-grid mb-8" aria-label="Monthly plan summary">
                        <article className="glass-panel planning-kpi-card">
                            <span className="planning-kpi-label">
                                Income Base ({plan.income_mode === 'manual' ? 'Manual' : 'Actual'})
                            </span>
                            <strong className="planning-kpi-value">{money(progress.incomeBase)}</strong>
                            <span className="text-xs text-muted">
                                Actual this month: {money(progress.actualIncome)}
                            </span>
                        </article>

                        <article className="glass-panel planning-kpi-card">
                            <span className="planning-kpi-label">
                                Savings Goal ({progress.savingsTargetPct}%)
                            </span>
                            <strong className="planning-kpi-value">
                                {money(progress.actualSavings)} / {money(progress.savingsTargetAmount)}
                            </strong>
                            <div className="planning-progress-track" aria-hidden="true">
                                <div
                                    className={`planning-progress-fill ${progress.savingsGap >= 0 ? 'is-ok' : 'is-warning'}`}
                                    style={{ width: `${savingsBarPct}%` }}
                                />
                            </div>
                            <span className="text-xs text-muted">
                                {progress.savingsRatePct != null
                                    ? `Savings rate: ${progress.savingsRatePct}%`
                                    : 'No income recorded this month'}
                            </span>
                        </article>

                        <article className="glass-panel planning-kpi-card">
                            <span className="planning-kpi-label">
                                Planned vs Actual Spending ({progress.totalAllocatedPct}%)
                            </span>
                            <strong className="planning-kpi-value">
                                {money(progress.actualSpending)} / {money(progress.totalPlannedSpending)}
                            </strong>
                            <span className={`text-xs ${progress.actualSpending > progress.totalPlannedSpending && progress.totalPlannedSpending > 0 ? 'text-danger' : 'text-muted'}`}>
                                {progress.totalPlannedSpending - progress.actualSpending >= 0
                                    ? `Remaining: ${money(progress.totalPlannedSpending - progress.actualSpending)}`
                                    : `Over by: ${money(progress.actualSpending - progress.totalPlannedSpending)}`}
                            </span>
                        </article>

                        <article className="glass-panel planning-kpi-card">
                            <span className="planning-kpi-label">Unallocated Share</span>
                            <strong className="planning-kpi-value">{progress.unallocatedPct}%</strong>
                            <span className="text-xs text-muted">
                                {plan.exists
                                    ? `${progress.allocations.length} ${progress.allocations.length === 1 ? 'bucket' : 'buckets'} configured`
                                    : 'Not saved yet — configure below'}
                            </span>
                        </article>
                    </section>

                    <div className="flex justify-between items-center mb-4 flex-wrap gap-3">
                        <h2 className="text-xl font-bold">Allocation Progress</h2>
                        {!editing && (
                            <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => {
                                    syncDraftFromPlan(plan);
                                    setSaveError('');
                                    setSaveMessage('');
                                    setEditing(true);
                                }}
                            >
                                <Pencil size={16} aria-hidden="true" /> Edit Plan
                            </button>
                        )}
                    </div>

                    {progress.allocations.length === 0 && !editing ? (
                        <div className="glass-panel p-6 mb-8">
                            <p className="text-text-secondary">
                                No spending buckets configured yet. Click Edit Plan to set your monthly percentages.
                            </p>
                        </div>
                    ) : (
                        <section className="planning-bucket-grid mb-8" aria-label="Budget allocation progress">
                            {progress.allocations.map(bucket => {
                                const fillPct = bucket.budgetAmount > 0
                                    ? Math.min(100, (bucket.spentAmount / bucket.budgetAmount) * 100)
                                    : bucket.spentAmount > 0 ? 100 : 0;
                                return (
                                    <article key={bucket.name} className="glass-panel planning-bucket-card">
                                        <div className="planning-bucket-header">
                                            <div>
                                                <h3 className="font-semibold text-lg">{bucket.name}</h3>
                                                <span className="text-xs text-muted">{bucket.percentage}% of income base</span>
                                            </div>
                                            <span className={`planning-status-pill is-${bucket.status}`}>
                                                {bucket.status === 'over'
                                                    ? 'Over budget'
                                                    : bucket.status === 'warning'
                                                        ? 'Near limit'
                                                        : 'On track'}
                                            </span>
                                        </div>

                                        <div className="planning-bucket-amounts">
                                            <span>Spent: <strong>{money(bucket.spentAmount)}</strong></span>
                                            <span>Budget: <strong>{money(bucket.budgetAmount)}</strong></span>
                                        </div>

                                        <div className="planning-progress-track" aria-hidden="true">
                                            <div
                                                className={`planning-progress-fill is-${bucket.status}`}
                                                style={{ width: `${fillPct}%` }}
                                            />
                                        </div>

                                        <div className="planning-bucket-footer">
                                            <span className={bucket.remainingAmount < 0 ? 'text-danger text-sm' : 'text-text-secondary text-sm'}>
                                                {bucket.remainingAmount >= 0
                                                    ? `${money(bucket.remainingAmount)} left`
                                                    : `${money(-bucket.remainingAmount)} over`}
                                            </span>
                                            <span className="text-xs text-muted">
                                                {bucket.utilizationPct != null ? `${bucket.utilizationPct}% used` : '0% used'}
                                            </span>
                                        </div>

                                        {bucket.categories.length > 0 ? (
                                            <div className="planning-category-tags">
                                                {bucket.categories.map(cat => (
                                                    <span key={cat} className="planning-category-tag">{cat}</span>
                                                ))}
                                            </div>
                                        ) : (
                                            <p className="text-xs text-muted mt-2">No categories linked yet.</p>
                                        )}
                                    </article>
                                );
                            })}

                            {progress.unmappedSpending > 0 && (
                                <article className="glass-panel planning-bucket-card planning-unmapped-card">
                                    <div className="planning-bucket-header">
                                        <div>
                                            <h3 className="font-semibold text-lg">Unmapped Spending</h3>
                                            <span className="text-xs text-muted">Categories not assigned to any bucket</span>
                                        </div>
                                        <strong className="text-danger">{money(progress.unmappedSpending)}</strong>
                                    </div>
                                    <ul className="planning-unmapped-list">
                                        {progress.unmappedCategories.map(item => (
                                            <li key={item.category}>
                                                <span>{item.category}</span>
                                                <span>{money(item.amount)}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </article>
                            )}
                        </section>
                    )}

                    {editing && (
                        <section className="glass-panel p-8 mb-8" aria-label="Configure monthly plan">
                            <div className="flex justify-between items-center flex-wrap gap-3 mb-6">
                                <div>
                                    <h2 className="text-xl font-bold">Configure Monthly Plan</h2>
                                    <p className="text-sm text-text-secondary">
                                        PiggyBank internal transfers are automatically excluded from monthly income and spending.
                                    </p>
                                </div>
                                <button type="button" className="btn btn-secondary" onClick={applyStarter503020}>
                                    <Sparkles size={16} aria-hidden="true" /> Apply 50 / 30 / 20 Starter
                                </button>
                            </div>

                            {saveError && <p className="mb-4 text-danger" role="alert">{saveError}</p>}

                            <form onSubmit={handleSavePlan} className="planning-editor-form">
                                <div className="planning-editor-top">
                                    <div className="planning-field">
                                        <span className="text-sm font-medium text-text-secondary">Income Base</span>
                                        <div className="planning-mode-toggle" role="group" aria-label="Income mode">
                                            <button
                                                type="button"
                                                className={`btn ${incomeMode === 'actual' ? 'btn-primary' : 'btn-secondary'}`}
                                                onClick={() => setIncomeMode('actual')}
                                            >
                                                Actual Monthly Income
                                            </button>
                                            <button
                                                type="button"
                                                className={`btn ${incomeMode === 'manual' ? 'btn-primary' : 'btn-secondary'}`}
                                                onClick={() => setIncomeMode('manual')}
                                            >
                                                Manual Expected Income
                                            </button>
                                        </div>
                                    </div>

                                    {incomeMode === 'manual' && (
                                        <div className="planning-field">
                                            <label htmlFor="manual-income-input" className="text-sm font-medium text-text-secondary">
                                                Expected Monthly Income ({displayCurrency})
                                            </label>
                                            <input
                                                id="manual-income-input"
                                                type="number"
                                                step="0.01"
                                                min="0.01"
                                                className="input-field"
                                                value={manualIncomeInput}
                                                onChange={(e) => setManualIncomeInput(e.target.value)}
                                                placeholder="60000"
                                                required
                                            />
                                        </div>
                                    )}

                                    <div className="planning-field">
                                        <label htmlFor="savings-target-input" className="text-sm font-medium text-text-secondary">
                                            Savings Target (%)
                                        </label>
                                        <input
                                            id="savings-target-input"
                                            type="number"
                                            step="0.01"
                                            min="0"
                                            max="100"
                                            className="input-field"
                                            value={savingsTargetInput}
                                            onChange={(e) => setSavingsTargetInput(e.target.value)}
                                            required
                                        />
                                    </div>
                                </div>

                                <div className="planning-total-bar">
                                    <div className="flex justify-between items-center text-sm mb-2">
                                        <span>Total Planned (Savings + Spending Buckets)</span>
                                        <strong className={draftTotalPct > 100 ? 'text-danger' : ''}>
                                            {draftTotalPct}% / 100%
                                        </strong>
                                    </div>
                                    <div className="planning-progress-track" aria-hidden="true">
                                        <div
                                            className={`planning-progress-fill ${draftTotalPct > 100 ? 'is-over' : 'is-ok'}`}
                                            style={{ width: `${Math.min(100, Math.max(0, draftTotalPct))}%` }}
                                        />
                                    </div>
                                </div>

                                <div className="planning-buckets-editor">
                                    <div className="flex justify-between items-center">
                                        <h3 className="font-semibold">Spending Buckets</h3>
                                        <button type="button" className="btn btn-secondary" onClick={addBucket}>
                                            <Plus size={16} aria-hidden="true" /> Add Bucket
                                        </button>
                                    </div>

                                    {draftAllocations.length === 0 && (
                                        <p className="text-sm text-muted">
                                            No spending buckets yet. Add one or apply the 50 / 30 / 20 starter.
                                        </p>
                                    )}

                                    {draftAllocations.map((bucket, index) => {
                                        const selectedElsewhere = new Set<string>();
                                        draftAllocations.forEach((other) => {
                                            if (other.key !== bucket.key) {
                                                other.categories.forEach(c => selectedElsewhere.add(c.toLowerCase()));
                                            }
                                        });
                                        const selectedHere = new Set(bucket.categories.map(c => c.toLowerCase()));

                                        return (
                                            <div key={bucket.key} className="planning-bucket-editor-card">
                                                <div className="planning-bucket-editor-row">
                                                    <div className="planning-field">
                                                        <label htmlFor={`bucket-name-${bucket.key}`} className="text-xs text-muted">
                                                            Bucket #{index + 1} Name
                                                        </label>
                                                        <input
                                                            id={`bucket-name-${bucket.key}`}
                                                            type="text"
                                                            maxLength={100}
                                                            className="input-field"
                                                            value={bucket.name}
                                                            onChange={(e) => updateBucket(bucket.key, { name: e.target.value })}
                                                            placeholder="e.g. Essentials"
                                                            required
                                                        />
                                                    </div>
                                                    <div className="planning-field planning-pct-field">
                                                        <label htmlFor={`bucket-pct-${bucket.key}`} className="text-xs text-muted">
                                                            Share (%)
                                                        </label>
                                                        <input
                                                            id={`bucket-pct-${bucket.key}`}
                                                            type="number"
                                                            step="0.01"
                                                            min="0.01"
                                                            max="100"
                                                            className="input-field"
                                                            value={bucket.percentage}
                                                            onChange={(e) => updateBucket(bucket.key, { percentage: e.target.value })}
                                                            placeholder="50"
                                                            required
                                                        />
                                                    </div>
                                                    <button
                                                        type="button"
                                                        className="btn btn-secondary planning-remove-btn"
                                                        aria-label={`Remove allocation ${bucket.name || index + 1}`}
                                                        onClick={() => removeBucket(bucket.key)}
                                                    >
                                                        <Trash2 size={16} aria-hidden="true" />
                                                    </button>
                                                </div>

                                                <div className="mt-3">
                                                    <span className="text-xs text-muted block mb-2">
                                                        Linked spending categories
                                                    </span>
                                                    <div className="planning-category-chips">
                                                        {availableCategories.map(cat => {
                                                            const lower = cat.toLowerCase();
                                                            const active = selectedHere.has(lower);
                                                            const disabled = !active && selectedElsewhere.has(lower);
                                                            return (
                                                                <button
                                                                    key={cat}
                                                                    type="button"
                                                                    disabled={disabled}
                                                                    aria-pressed={active}
                                                                    className={`planning-chip${active ? ' is-selected' : ''}`}
                                                                    onClick={() => toggleCategoryForBucket(bucket.key, cat)}
                                                                    title={disabled ? 'Already assigned to another bucket' : undefined}
                                                                >
                                                                    {cat}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                    <div className="planning-custom-cat-row">
                                                        <input
                                                            type="text"
                                                            className="input-field"
                                                            value={bucket.customCategory}
                                                            onChange={(e) => updateBucket(bucket.key, { customCategory: e.target.value })}
                                                            onKeyDown={(e) => {
                                                                if (e.key === 'Enter') {
                                                                    e.preventDefault();
                                                                    addCustomCategoryToBucket(bucket.key);
                                                                }
                                                            }}
                                                            placeholder="Add another category name..."
                                                            aria-label={`Add category to ${bucket.name || `bucket ${index + 1}`}`}
                                                        />
                                                        <button
                                                            type="button"
                                                            className="btn btn-secondary"
                                                            onClick={() => addCustomCategoryToBucket(bucket.key)}
                                                        >
                                                            Add
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                <div className="flex flex-wrap gap-3 pt-2">
                                    <button type="submit" className="btn btn-primary" disabled={saving || draftTotalPct > 100}>
                                        {saving ? 'Saving...' : 'Save Plan'}
                                    </button>
                                    {plan.exists && (
                                        <button
                                            type="button"
                                            className="btn btn-secondary"
                                            disabled={saving}
                                            onClick={() => {
                                                syncDraftFromPlan(plan);
                                                setSaveError('');
                                                setEditing(false);
                                            }}
                                        >
                                            Cancel
                                        </button>
                                    )}
                                </div>
                            </form>
                        </section>
                    )}
                </>
            )}

            <FloatingTools />
        </main>
    );
};
