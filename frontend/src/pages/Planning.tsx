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
import type { AllocationKind, IncomeMode, MonthlyPlan, MonthlyPlanPayload, PlanPeriod } from '../types';
import { convertLedger } from '../utils/ledgerAnalytics';
import {
    PERIOD_LABELS,
    PERIOD_UNITS,
    PLAN_PERIODS,
    buildPlanPieSlices,
    computePlanReport,
    convertPeriodAmount,
    type AllocationStatus,
    type ItemReport,
    cycleIndexFor,
    cycleStart,
} from '../utils/planningMath';
import { asDateFormat, formatDate, parseDate, todayIsoDate } from '../utils/dates';
import { formatMoney } from '../utils/money';
import { displayCurrencyOptions } from '../utils/currency';
import { ThemedSelect } from '../components/ThemedSelect';
import { DateTextField } from '../components/DateTextField';
import { FloatingTools } from '../components/FloatingTools';
import { PlanAllocationPie } from '../components/PlanAllocationPie';
import { PlanBudgetReport } from '../components/PlanBudgetReport';

type SizeType = 'percentage' | 'amount';

interface DraftAllocation {
    key: string;
    name: string;
    kind: AllocationKind;
    period: PlanPeriod;
    piggyBankIds: number[];
    sizeType: SizeType;
    value: string;
    categories: string[];
    customCategory: string;
}

const makeDraftKey = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const toDraftAllocations = (plan: MonthlyPlan): DraftAllocation[] =>
    plan.allocations.map(item => ({
        key: makeDraftKey(),
        name: item.name,
        kind: item.kind,
        period: item.period,
        piggyBankIds: [...item.piggy_bank_ids],
        sizeType: item.amount != null ? 'amount' : 'percentage',
        value: String(item.amount ?? item.percentage ?? ''),
        categories: [...item.categories],
        customCategory: '',
    }));

const DEFAULT_PLAN: MonthlyPlan = {
    exists: false,
    name: 'My Plan',
    period: 'monthly',
    start_date: `${todayIsoDate().slice(0, 8)}01`,
    income_mode: 'actual',
    manual_income: null,
    allocations: [],
    updated_at: null,
};

const dayBefore = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
};

const STATUS_LABELS: Record<AllocationStatus, string> = {
    ok: 'On track',
    warning: 'Near limit',
    over: 'Over budget',
    met: 'Met',
    pending: 'In progress',
    behind: 'Behind',
};

const KIND_LABELS: Record<AllocationKind, string> = {
    cap: 'Cap',
    target: 'Target',
};

export const Planning = () => {
    const { user, updateUser } = useAuth();
    const { rates, isLoading: ratesLoading } = useRates();
    const { banks, entries, loading: ledgerLoading, error: ledgerError } = useLedgerEntries();

    const [plan, setPlan] = useState<MonthlyPlan>(DEFAULT_PLAN);
    const [planLoading, setPlanLoading] = useState(true);
    const [planError, setPlanError] = useState('');
    const [savedCategories, setSavedCategories] = useState<string[]>([]);
    const [selectedCycle, setSelectedCycle] = useState<number | null>(null);
    const [pieBasis, setPieBasis] = useState<PlanPeriod>('monthly');

    const [editing, setEditing] = useState(false);
    const [periodInput, setPeriodInput] = useState<PlanPeriod>('monthly');
    const [startDateText, setStartDateText] = useState('');
    const [incomeMode, setIncomeMode] = useState<IncomeMode>('actual');
    const [manualIncomeInput, setManualIncomeInput] = useState('');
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
        setPeriodInput(loadedPlan.period);
        setStartDateText(formatDate(loadedPlan.start_date, dateFormat));
        setIncomeMode(loadedPlan.income_mode);
        setManualIncomeInput(loadedPlan.manual_income != null ? String(loadedPlan.manual_income) : '');
        setDraftAllocations(toDraftAllocations(loadedPlan));
    };

    const applyLoadedPlan = (loadedPlan: MonthlyPlan) => {
        setPlan(loadedPlan);
        setPieBasis(loadedPlan.period);
        setSelectedCycle(null);
        syncDraftFromPlan(loadedPlan);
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
                applyLoadedPlan(loadedPlan);
                setEditing(!loadedPlan.exists);
                setSavedCategories(cats.map(cat => cat.name));
            })
            .catch(err => {
                if (active) setPlanError(getApiError(err, 'Could not load plan.'));
            })
            .finally(() => {
                if (active) setPlanLoading(false);
            });
        return () => { active = false; };
        // applyLoadedPlan only uses state setters and the date format at load time.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isEnabled]);

    const { converted, missing } = useMemo(
        () => convertLedger(entries, displayCurrency, rates),
        [entries, displayCurrency, rates],
    );

    const today = todayIsoDate();
    const currentCycle = cycleIndexFor(plan.start_date, plan.period, today);
    const cycle = selectedCycle ?? currentCycle;

    const report = useMemo(
        () => computePlanReport(converted, plan, cycle, today),
        [converted, plan, cycle, today],
    );
    const bankNames = useMemo(() => new Map(banks.map(bank => [bank.id, bank.name])), [banks]);
    const pieSlices = useMemo(
        () => buildPlanPieSlices(plan, report.incomeBase, pieBasis),
        [plan, report.incomeBase, pieBasis],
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
            setPlanError(getApiError(err, 'Could not enable Planning.'));
        } finally {
            setEnabling(false);
        }
    };

    const money = (value: number) => (hidden ? '****' : formatMoney(value, displayCurrency));
    const rangeLabel = (from: string, endExclusive: string) => {
        const to = dayBefore(endExclusive);
        return from === to ? formatDate(from, dateFormat) : `${formatDate(from, dateFormat)} – ${formatDate(to, dateFormat)}`;
    };
    const cycleLabel = (index: number) => rangeLabel(
        cycleStart(plan.start_date, plan.period, index),
        cycleStart(plan.start_date, plan.period, index + 1),
    );
    const sizeLabel = (item: ItemReport) => {
        const bound = item.kind === 'target' ? 'At least' : 'At most';
        const unit = PERIOD_UNITS[item.period];
        return item.fixedAmount != null
            ? `${bound} ${money(item.fixedAmount)} per ${unit} (${item.sharePct}%)`
            : `${bound} ${item.sharePct}% of income per ${unit}`;
    };

    const draftManualIncome = Number(manualIncomeInput);
    const draftManualValid = incomeMode === 'manual' && Number.isFinite(draftManualIncome) && draftManualIncome > 0;
    const draftTotalPct = Math.round(draftAllocations.reduce((sum, item) => {
        const value = Number(item.value);
        if (!Number.isFinite(value) || value <= 0) return sum;
        if (item.sizeType === 'percentage') return sum + value;
        return draftManualValid
            ? sum + (convertPeriodAmount(value, item.period, periodInput) * 100) / draftManualIncome
            : sum;
    }, 0) * 100) / 100;
    const hasFixedAmounts = draftAllocations.some(item => item.sizeType === 'amount');

    const addBucket = () => {
        setDraftAllocations(current => [
            ...current,
            {
                key: makeDraftKey(), name: '', kind: 'cap', period: periodInput, piggyBankIds: [],
                sizeType: 'percentage', value: '', categories: [], customCategory: '',
            },
        ]);
    };

    const removeBucket = (key: string) => {
        setDraftAllocations(current => current.filter(item => item.key !== key));
    };

    const updateBucket = (key: string, patch: Partial<DraftAllocation>) => {
        setDraftAllocations(current => current.map(item => (item.key === key ? { ...item, ...patch } : item)));
    };

    const toggleBankForBucket = (key: string, bankId: number) => {
        setDraftAllocations(current => current.map(item => {
            if (item.key !== key) return item;
            const exists = item.piggyBankIds.includes(bankId);
            return {
                ...item,
                piggyBankIds: exists ? item.piggyBankIds.filter(id => id !== bankId) : [...item.piggyBankIds, bankId],
            };
        }));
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
            setSaveError(`Category "${trimmed}" is already assigned to another item.`);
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
            availableCategories.filter(cat => keywords.some(kw => cat.toLowerCase().includes(kw)));
        const essentialsCats = findMatches(['food', 'rent', 'housing', 'grocer', 'utilit', 'transport', 'health', 'medical', 'bill']);
        const essentialsSet = new Set(essentialsCats.map(c => c.toLowerCase()));
        const lifestyleCats = findMatches(['entertain', 'shop', 'travel', 'hobby', 'dining', 'cafe', 'coffee', 'sub'])
            .filter(cat => !essentialsSet.has(cat.toLowerCase()));
        const item = (name: string, kind: AllocationKind, value: string, categories: string[]): DraftAllocation => ({
            key: makeDraftKey(), name, kind, period: periodInput, piggyBankIds: [],
            sizeType: 'percentage', value, categories, customCategory: '',
        });
        setDraftAllocations([
            item('Essentials', 'cap', '50', essentialsCats),
            item('Lifestyle', 'cap', '30', lifestyleCats),
            item('Savings', 'target', '20', []),
        ]);
        setSaveError('');
        setSaveMessage('');
    };

    const handleSavePlan = async (event: React.FormEvent) => {
        event.preventDefault();
        setSaveError('');
        setSaveMessage('');

        const startDate = parseDate(startDateText, dateFormat);
        if (!startDate) {
            setSaveError(`Enter a valid start date (${dateFormat}).`);
            return;
        }

        let manualIncome: number | null = null;
        if (incomeMode === 'manual') {
            if (!draftManualValid) {
                setSaveError(`Enter a positive expected income per ${PERIOD_UNITS[periodInput]}.`);
                return;
            }
            manualIncome = draftManualIncome;
        } else if (hasFixedAmounts) {
            setSaveError('Fixed amounts need an expected income. Switch the income base to Expected Income or use percentages.');
            return;
        }

        const parsedAllocations: MonthlyPlanPayload['allocations'] = [];
        for (const item of draftAllocations) {
            const trimmedName = item.name.trim();
            const value = Number(item.value);
            if (!trimmedName) {
                setSaveError('Every plan item needs a name.');
                return;
            }
            if (item.sizeType === 'percentage' && (!Number.isFinite(value) || value <= 0 || value > 100)) {
                setSaveError(`"${trimmedName}" needs a percentage greater than 0 and up to 100.`);
                return;
            }
            if (item.sizeType === 'amount' && (!Number.isFinite(value) || value <= 0)) {
                setSaveError(`"${trimmedName}" needs an amount greater than 0.`);
                return;
            }
            const sharedBank = item.kind === 'target' && draftAllocations.some(other =>
                other.key !== item.key && other.kind === 'target' && other.piggyBankIds.some(id => item.piggyBankIds.includes(id)));
            if (sharedBank) {
                setSaveError(`"${trimmedName}" shares a PiggyBank with another target; each PiggyBank can feed one target.`);
                return;
            }
            if (item.kind === 'target' && item.piggyBankIds.length === 0) {
                setSaveError(`"${trimmedName}" is a target: choose at least one PiggyBank it saves into.`);
                return;
            }
            parsedAllocations.push({
                name: trimmedName,
                kind: item.kind,
                period: item.period,
                percentage: item.sizeType === 'percentage' ? value : null,
                amount: item.sizeType === 'amount' ? value : null,
                categories: item.kind === 'cap' ? item.categories : [],
                piggy_bank_ids: item.kind === 'target' ? item.piggyBankIds : [],
            });
        }

        if (draftTotalPct > 100) {
            setSaveError('Plan items cannot exceed 100% of income.');
            return;
        }

        setSaving(true);
        try {
            const saved = await planningApi.savePlan({
                name: plan.name,
                period: periodInput,
                start_date: startDate,
                income_mode: incomeMode,
                manual_income: manualIncome,
                allocations: parsedAllocations,
            });
            applyLoadedPlan(saved);
            setEditing(false);
            setSaveMessage('Plan saved.');
        } catch (err) {
            setSaveError(getApiError(err, 'Could not save plan.'));
        } finally {
            setSaving(false);
        }
    };

    const notStarted = plan.exists && cycle < 0;

    return (
        <main className="container page-layout-container with-floating-tools animate-fade-in planning-page">
            <header className="reports-header">
                <div>
                    <Link to="/" className="text-accent-primary">← Back</Link>
                    <h1 className="dashboard-title">Budget Planning</h1>
                    <p className="text-text-secondary">
                        Cap what you spend and set what you save, then track both from your start date.
                    </p>
                </div>
                <div className="planning-header-controls">
                    {isEnabled && plan.exists && !notStarted && (
                        <div className="planning-month-switcher" role="group" aria-label="Select plan cycle">
                            <button
                                type="button"
                                className="btn btn-secondary"
                                aria-label="Previous cycle"
                                disabled={cycle <= 0}
                                onClick={() => setSelectedCycle(Math.max(0, cycle - 1))}
                            >
                                <ChevronLeft size={16} aria-hidden="true" />
                            </button>
                            <span className="planning-month-label">{cycleLabel(cycle)}</span>
                            <button
                                type="button"
                                className="btn btn-secondary"
                                aria-label="Next cycle"
                                disabled={cycle >= currentCycle}
                                onClick={() => setSelectedCycle(cycle + 1 >= currentCycle ? null : cycle + 1)}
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
                    <h2 className="text-xl font-bold mb-2">Planning is turned off</h2>
                    <p className="text-text-secondary mb-6">
                        Enable this optional module to set spending caps and savings targets as percentages or amounts of your income.
                    </p>
                    {planError && <p className="text-danger mb-4" role="alert">{planError}</p>}
                    <div className="flex flex-wrap gap-3">
                        <button type="button" className="btn btn-primary" disabled={enabling} onClick={handleEnableModule}>
                            {enabling ? 'Enabling...' : 'Enable Planning'}
                        </button>
                        <Link to="/settings" className="btn btn-secondary">Open Settings</Link>
                    </div>
                </section>
            ) : (planLoading || ledgerLoading || ratesLoading) ? (
                <p className="text-muted">Loading plan…</p>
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

                    {notStarted && (
                        <div className="glass-panel p-6 mb-8">
                            <p className="text-text-secondary">
                                This plan starts on {formatDate(plan.start_date, dateFormat)}. The report begins with its first cycle.
                            </p>
                        </div>
                    )}

                    {plan.exists && !notStarted && (
                        <PlanBudgetReport
                            report={report}
                            currency={displayCurrency}
                            hidden={hidden}
                            sinceLabel={formatDate(plan.start_date, dateFormat)}
                            throughLabel={formatDate(report.asOf, dateFormat)}
                        />
                    )}

                    {plan.exists && (
                        <section className="planning-kpi-grid mb-8" aria-label="Plan summary">
                            <article className="glass-panel planning-kpi-card">
                                <span className="planning-kpi-label">
                                    Income Base ({plan.income_mode === 'manual' ? `Expected per ${PERIOD_UNITS[plan.period]}` : 'Actual this cycle'})
                                </span>
                                <strong className="planning-kpi-value">{money(report.incomeBase)}</strong>
                                <span className="text-xs text-muted">Actual this cycle: {money(report.cycleIncome)}</span>
                            </article>
                            <article className="glass-panel planning-kpi-card">
                                <span className="planning-kpi-label">Spent This Cycle</span>
                                <strong className="planning-kpi-value">{money(report.cycleSpending)}</strong>
                                <span className="text-xs text-muted">All spending, linked or not</span>
                            </article>
                            <article className="glass-panel planning-kpi-card">
                                <span className="planning-kpi-label">Planned Share</span>
                                <strong className="planning-kpi-value">{report.plannedPct}%</strong>
                                <span className="text-xs text-muted">
                                    {PERIOD_LABELS[plan.period]} plan · {plan.allocations.length} {plan.allocations.length === 1 ? 'item' : 'items'}
                                </span>
                            </article>
                            <article className="glass-panel planning-kpi-card">
                                <span className="planning-kpi-label">Unplanned Share</span>
                                <strong className="planning-kpi-value">{report.unplannedPct}%</strong>
                                <span className="text-xs text-muted">Starts {formatDate(plan.start_date, dateFormat)}</span>
                            </article>
                        </section>
                    )}

                    {plan.exists && plan.allocations.length > 0 && (
                        <div className="mb-8">
                            <PlanAllocationPie
                                slices={pieSlices}
                                currency={displayCurrency}
                                hidden={hidden}
                                displayPeriod={pieBasis}
                                onDisplayPeriodChange={setPieBasis}
                            />
                        </div>
                    )}

                    <div className="flex justify-between items-center mb-4 flex-wrap gap-3">
                        <h2 className="text-xl font-bold">This Cycle</h2>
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

                    {report.items.length === 0 && !editing ? (
                        <div className="glass-panel p-6 mb-8">
                            <p className="text-text-secondary">
                                No plan items yet. Click Edit Plan to add caps and targets.
                            </p>
                        </div>
                    ) : !notStarted && report.items.length > 0 && (
                        <section className="planning-bucket-grid mb-8" aria-label="Plan items this cycle">
                            {report.items.map(item => {
                                const isTarget = item.kind === 'target';
                                const fillPct = item.available > 0
                                    ? Math.min(100, (item.cycleActual / item.available) * 100)
                                    : item.cycleActual > 0 ? 100 : 0;
                                const ownCycle = rangeLabel(item.itemCycleStart, item.itemCycleEndExclusive);
                                return (
                                    <article key={item.name} className="glass-panel planning-bucket-card">
                                        <div className="planning-bucket-header">
                                            <div>
                                                <h3 className="font-semibold text-lg">{item.name}</h3>
                                                <span className="text-xs text-muted">{sizeLabel(item)}</span>
                                            </div>
                                            <span className={`planning-status-pill is-${item.status}`}>
                                                {STATUS_LABELS[item.status]}
                                            </span>
                                        </div>

                                        {item.period !== plan.period && (
                                            <span className="text-xs text-muted">{PERIOD_LABELS[item.period]} cycle: {ownCycle}</span>
                                        )}

                                        <div className="planning-bucket-amounts">
                                            <span>{isTarget ? 'Saved' : 'Spent'}: <strong>{money(item.cycleActual)}</strong></span>
                                            <span>{isTarget ? 'Need' : 'Available'}: <strong>{money(item.available)}</strong></span>
                                        </div>

                                        <div className="planning-progress-track" aria-hidden="true">
                                            <div className={`planning-progress-fill is-${item.status}`} style={{ width: `${fillPct}%` }} />
                                        </div>

                                        <div className="planning-bucket-footer">
                                            {isTarget ? (
                                                <span className={item.status === 'behind' ? 'text-danger text-sm' : 'text-text-secondary text-sm'}>
                                                    {item.remaining > 0 ? `${money(item.remaining)} to go` : 'Target reached'}
                                                </span>
                                            ) : (
                                                <span className={item.remaining < 0 ? 'text-danger text-sm' : 'text-text-secondary text-sm'}>
                                                    {item.remaining >= 0 ? `${money(item.remaining)} left` : `${money(-item.remaining)} over`}
                                                </span>
                                            )}
                                            <span className="text-xs text-muted">
                                                {item.carryIn === 0
                                                    ? `${isTarget ? 'Target' : 'Budget'} ${money(item.cycleBudget)}`
                                                    : isTarget
                                                        ? `${money(item.cycleBudget)} + ${money(item.carryIn)} owed`
                                                        : `${money(item.cycleBudget)} ${item.carryIn > 0 ? '+' : '−'} ${money(Math.abs(item.carryIn))} carried`}
                                            </span>
                                        </div>

                                        {isTarget ? (
                                            <div className="planning-category-tags">
                                                {item.piggyBankIds.map(id => (
                                                    <span key={id} className="planning-category-tag">{bankNames.get(id) ?? `PiggyBank ${id}`}</span>
                                                ))}
                                            </div>
                                        ) : item.categories.length > 0 ? (
                                            <div className="planning-category-tags">
                                                {item.categories.map(cat => (
                                                    <span key={cat} className="planning-category-tag">{cat}</span>
                                                ))}
                                            </div>
                                        ) : (
                                            <p className="text-xs text-muted mt-2">No categories linked; the whole budget is set aside.</p>
                                        )}
                                    </article>
                                );
                            })}

                            {report.unmappedSpending > 0 && (
                                <article className="glass-panel planning-bucket-card planning-unmapped-card">
                                    <div className="planning-bucket-header">
                                        <div>
                                            <h3 className="font-semibold text-lg">Unlinked Spending</h3>
                                            <span className="text-xs text-muted">Categories not linked to any item</span>
                                        </div>
                                        <strong className="text-danger">{money(report.unmappedSpending)}</strong>
                                    </div>
                                    <ul className="planning-unmapped-list">
                                        {report.unmappedCategories.map(item => (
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
                        <section className="glass-panel p-8 mb-8 planning-editor-card" aria-label="Configure plan">
                            <div className="planning-editor-header mb-6">
                                <div className="planning-editor-heading">
                                    <h2 className="text-xl font-bold">Configure Plan</h2>
                                    <p className="text-sm text-text-secondary">
                                        A cap limits spending in its categories: unspent budget rolls over, overspending is deducted from the next cycle.
                                        A target counts transfers into its PiggyBanks: a shortfall carries forward, extra savings do not lower the next target.
                                        Each item can run on its own cycle, counted from the start date.
                                    </p>
                                </div>
                                <button type="button" className="btn btn-secondary planning-starter-btn" onClick={applyStarter503020}>
                                    <Sparkles size={16} aria-hidden="true" /> Apply 50 / 30 / 20 Starter
                                </button>
                            </div>

                            {saveError && <p className="mb-4 text-danger" role="alert">{saveError}</p>}

                            <form onSubmit={handleSavePlan} className="planning-editor-form">
                                <div>
                                    <div className="planning-editor-top">
                                        <div className="planning-field">
                                            <span className="text-sm font-medium text-text-secondary">Plan Cycle</span>
                                            <ThemedSelect
                                                ariaLabel="Plan cycle"
                                                value={periodInput}
                                                onChange={value => setPeriodInput(value as PlanPeriod)}
                                                options={PLAN_PERIODS.map(period => ({ value: period, label: PERIOD_LABELS[period] }))}
                                            />
                                        </div>
                                        <div className="planning-field">
                                            <DateTextField
                                                id="plan-start-date"
                                                label="Start Date"
                                                value={startDateText}
                                                onChange={setStartDateText}
                                                dateFormat={dateFormat}
                                                required
                                            />
                                        </div>
                                    </div>
                                    <p className="text-xs text-muted mt-2">
                                        Cycles are counted from the start date, e.g. a monthly plan starting on the 25th runs from the 25th to the 24th.
                                        The plan cycle sets the income period and the report; new items start with it.
                                    </p>
                                </div>

                                <div className="planning-editor-top">
                                    <div className="planning-field">
                                        <span className="text-sm font-medium text-text-secondary">Income Base</span>
                                        <div className="planning-mode-toggle" role="group" aria-label="Income mode">
                                            <button
                                                type="button"
                                                aria-pressed={incomeMode === 'actual'}
                                                className={`btn ${incomeMode === 'actual' ? 'btn-primary' : 'btn-secondary'}`}
                                                onClick={() => setIncomeMode('actual')}
                                            >
                                                Actual Income
                                            </button>
                                            <button
                                                type="button"
                                                aria-pressed={incomeMode === 'manual'}
                                                className={`btn ${incomeMode === 'manual' ? 'btn-primary' : 'btn-secondary'}`}
                                                onClick={() => setIncomeMode('manual')}
                                            >
                                                Expected Income
                                            </button>
                                        </div>
                                        <span className="text-xs text-muted">
                                            {incomeMode === 'actual'
                                                ? 'All income recorded within each cycle.'
                                                : 'A fixed expected income for every cycle; needed for fixed amounts.'}
                                        </span>
                                    </div>

                                    {incomeMode === 'manual' && (
                                        <div className="planning-field">
                                            <label htmlFor="manual-income-input" className="text-sm font-medium text-text-secondary">
                                                Expected Income per {PERIOD_UNITS[periodInput]} ({displayCurrency})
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
                                </div>

                                <div className="planning-total-bar">
                                    <div className="flex justify-between items-center text-sm mb-2 gap-2 flex-wrap">
                                        <span>Total Planned</span>
                                        <strong className={draftTotalPct > 100 ? 'text-danger' : ''}>
                                            {draftTotalPct}% / 100% · Unplanned {Math.max(0, Math.round((100 - draftTotalPct) * 100) / 100)}%
                                        </strong>
                                    </div>
                                    <div className="planning-progress-track" aria-hidden="true">
                                        <div
                                            className={`planning-progress-fill ${draftTotalPct > 100 ? 'is-over' : 'is-ok'}`}
                                            style={{ width: `${Math.min(100, Math.max(0, draftTotalPct))}%` }}
                                        />
                                    </div>
                                    {hasFixedAmounts && incomeMode !== 'manual' && (
                                        <p className="text-xs text-danger mt-2" role="alert">
                                            Fixed amounts need Expected Income as the income base.
                                        </p>
                                    )}
                                </div>

                                <div className="planning-buckets-editor">
                                    <div className="flex justify-between items-center">
                                        <h3 className="font-semibold">Plan Items</h3>
                                        <button type="button" className="btn btn-secondary" onClick={addBucket}>
                                            <Plus size={16} aria-hidden="true" /> Add Item
                                        </button>
                                    </div>

                                    {draftAllocations.length === 0 && (
                                        <p className="text-sm text-muted">
                                            No items yet. Add one or apply the 50 / 30 / 20 starter.
                                        </p>
                                    )}

                                    {draftAllocations.map((bucket, index) => {
                                        const selectedElsewhere = new Set<string>();
                                        draftAllocations.forEach((other) => {
                                            if (other.key !== bucket.key && other.kind === 'cap') {
                                                other.categories.forEach(c => selectedElsewhere.add(c.toLowerCase()));
                                            }
                                        });
                                        const selectedHere = new Set(bucket.categories.map(c => c.toLowerCase()));
                                        const isAmount = bucket.sizeType === 'amount';
                                        const isTarget = bucket.kind === 'target';
                                        const bound = isTarget ? 'At least' : 'At most';
                                        const label = bucket.name || `item ${index + 1}`;

                                        return (
                                            <div key={bucket.key} className="planning-bucket-editor-card">
                                                <div className="planning-bucket-editor-row">
                                                    <div className="planning-field">
                                                        <label htmlFor={`bucket-name-${bucket.key}`} className="text-xs text-muted">
                                                            Item #{index + 1} Name
                                                        </label>
                                                        <input
                                                            id={`bucket-name-${bucket.key}`}
                                                            type="text"
                                                            maxLength={100}
                                                            className="input-field"
                                                            value={bucket.name}
                                                            onChange={(e) => updateBucket(bucket.key, { name: e.target.value })}
                                                            placeholder="e.g. Rental"
                                                            required
                                                        />
                                                    </div>
                                                    <div className="planning-field planning-size-field">
                                                        <span className="text-xs text-muted">Type</span>
                                                        <ThemedSelect
                                                            ariaLabel={`Type for ${label}`}
                                                            value={bucket.kind}
                                                            onChange={value => updateBucket(bucket.key, { kind: value as AllocationKind })}
                                                            options={(['cap', 'target'] as AllocationKind[]).map(kind => ({ value: kind, label: KIND_LABELS[kind] }))}
                                                        />
                                                    </div>
                                                    <div className="planning-field planning-size-field">
                                                        <span className="text-xs text-muted">Cycle</span>
                                                        <ThemedSelect
                                                            ariaLabel={`Cycle for ${label}`}
                                                            value={bucket.period}
                                                            onChange={value => updateBucket(bucket.key, { period: value as PlanPeriod })}
                                                            options={PLAN_PERIODS.map(period => ({ value: period, label: PERIOD_LABELS[period] }))}
                                                        />
                                                    </div>
                                                    <div className="planning-field planning-size-field">
                                                        <span className="text-xs text-muted">Size</span>
                                                        <ThemedSelect
                                                            ariaLabel={`Size for ${label}`}
                                                            value={bucket.sizeType}
                                                            onChange={value => updateBucket(bucket.key, { sizeType: value as SizeType })}
                                                            options={[
                                                                { value: 'percentage', label: '% of income' },
                                                                { value: 'amount', label: 'Fixed amount' },
                                                            ]}
                                                        />
                                                    </div>
                                                    <div className="planning-field planning-pct-field">
                                                        <label htmlFor={`bucket-value-${bucket.key}`} className="text-xs text-muted">
                                                            {isAmount ? `${bound} (${displayCurrency})` : `${bound} (%)`}
                                                        </label>
                                                        <input
                                                            id={`bucket-value-${bucket.key}`}
                                                            type="number"
                                                            step="0.01"
                                                            min="0.01"
                                                            max={isAmount ? undefined : 100}
                                                            className="input-field"
                                                            value={bucket.value}
                                                            onChange={(e) => updateBucket(bucket.key, { value: e.target.value })}
                                                            placeholder={isAmount ? '5000' : '10'}
                                                            required
                                                        />
                                                    </div>
                                                    <button
                                                        type="button"
                                                        className="btn btn-secondary planning-remove-btn"
                                                        aria-label={`Remove ${label}`}
                                                        onClick={() => removeBucket(bucket.key)}
                                                    >
                                                        <Trash2 size={16} aria-hidden="true" />
                                                    </button>
                                                </div>

                                                {isTarget ? (
                                                    <div className="mt-3">
                                                        <span className="text-xs text-muted block mb-2">
                                                            PiggyBanks this target saves into (transfers in count as saved, transfers out are subtracted)
                                                        </span>
                                                        {banks.length === 0 ? (
                                                            <p className="text-xs text-muted">No PiggyBanks yet.</p>
                                                        ) : (
                                                            <div className="planning-category-chips">
                                                                {banks.map(piggy => {
                                                                    const active = bucket.piggyBankIds.includes(piggy.id);
                                                                    const takenBy = draftAllocations.find(other =>
                                                                        other.key !== bucket.key && other.kind === 'target' && other.piggyBankIds.includes(piggy.id));
                                                                    return (
                                                                        <button
                                                                            key={piggy.id}
                                                                            type="button"
                                                                            disabled={!active && Boolean(takenBy)}
                                                                            title={!active && takenBy ? `Already linked to ${takenBy.name || 'another target'}` : undefined}
                                                                            aria-pressed={active}
                                                                            className={`planning-chip${active ? ' is-selected' : ''}`}
                                                                            onClick={() => toggleBankForBucket(bucket.key, piggy.id)}
                                                                        >
                                                                            {piggy.name}
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                        )}
                                                    </div>
                                                ) : (
                                                <div className="mt-3">
                                                    <span className="text-xs text-muted block mb-2">
                                                        Linked spending categories (leave empty to set the whole budget aside)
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
                                                                    title={disabled ? 'Already linked to another item' : undefined}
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
                                                            aria-label={`Add category to ${label}`}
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
                                                )}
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
