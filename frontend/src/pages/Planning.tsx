import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight, Copy, NotebookPen, Pencil, Plus, Power, Sparkles, Target, Trash2 } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { useNotes } from '../context/notes-context';
import { useRates } from '../context/useRates';
import { useLedgerEntries } from '../context/useLedgerEntries';
import { authApi } from '../api/auth';
import { categoriesApi } from '../api/categories';
import { getApiError } from '../api/client';
import { planningApi } from '../api/planning';
import { pocketsApi } from '../api/pockets';
import type { AllocationKind, IncomeMode, MonthlyPlan, MonthlyPlanPayload, PlanPeriod, SavingsPocket } from '../types';
import { convertLedger } from '../utils/ledgerAnalytics';
import {
    PERIOD_LABELS,
    PERIOD_UNITS,
    PLAN_PERIODS,
    allocationSharePct,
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
import { convertPocketChanges, convertPocketRooms, keptPockets, needsRefill, summarizePocketBanks, targetsOverlap } from '../utils/pockets';
import { displayCurrencyOptions } from '../utils/currency';
import { ConfirmModal } from '../components/ConfirmModal';
import { ThemedSelect } from '../components/ThemedSelect';
import { DateTextField } from '../components/DateTextField';
import { FloatingTools } from '../components/FloatingTools';
import { PlanEditorDialog } from '../components/PlanEditorDialog';
import { PlanAllocationPie } from '../components/PlanAllocationPie';
import { PlanBudgetReport } from '../components/PlanBudgetReport';
import { SavingsTargets } from '../components/SavingsTargets';
import { TargetProgress } from '../components/TargetProgress';

type SizeType = 'percentage' | 'amount';

interface DraftAllocation {
    key: string;
    name: string;
    kind: AllocationKind;
    period: PlanPeriod;
    piggyBankIds: number[];
    pocketIds: number[];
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
        pocketIds: [...(item.pocket_ids ?? [])],
        sizeType: item.amount != null ? 'amount' : 'percentage',
        value: String(item.amount ?? item.percentage ?? ''),
        categories: [...item.categories],
        customCategory: '',
    }));

const makeDefaultNewPlan = (index: number): MonthlyPlan => ({
    exists: false,
    name: index <= 1 ? 'My Plan' : `Plan ${index}`,
    period: 'monthly',
    start_date: `${todayIsoDate().slice(0, 8)}01`,
    income_mode: 'actual',
    manual_income: null,
    is_active: false,
    allocations: [],
    updated_at: null,
});

const dayBefore = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
};

const KEPT_LABELS = { used: 'Used', below: 'Below target', kept: 'Kept' } as const;

const INCOME_GOAL_LABELS = { met: 'Met', pending: 'In progress', short: 'Short' } as const;

const STATUS_LABELS: Record<AllocationStatus, string> = {
    ok: 'On track',
    warning: 'Near limit',
    over: 'Over budget',
    met: 'Met',
    full: 'Full',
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

    const { openDialog } = useNotes();
    const [plans, setPlans] = useState<MonthlyPlan[]>([]);
    const [selectedPlanId, setSelectedPlanId] = useState<number | 'new' | null>(null);
    const [planLoading, setPlanLoading] = useState(true);
    const [planError, setPlanError] = useState('');
    const [savedCategories, setSavedCategories] = useState<string[]>([]);
    const [pockets, setPockets] = useState<SavingsPocket[]>([]);
    const [selectedCycle, setSelectedCycle] = useState<number | null>(null);
    const [pieBasis, setPieBasis] = useState<PlanPeriod>('monthly');

    const [editing, setEditing] = useState(false);
    const [nameInput, setNameInput] = useState('My Plan');
    const [periodInput, setPeriodInput] = useState<PlanPeriod>('monthly');
    const [startDateText, setStartDateText] = useState('');
    const [incomeMode, setIncomeMode] = useState<IncomeMode>('actual');
    const [manualIncomeInput, setManualIncomeInput] = useState('');
    const [draftActivateOnCreate, setDraftActivateOnCreate] = useState(true);
    const [draftAllocations, setDraftAllocations] = useState<DraftAllocation[]>([]);
    // The editor keeps one plan item open at a time; the rest show as one-line summaries.
    const [openItemKey, setOpenItemKey] = useState<string | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [helpOpen, setHelpOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [togglingActive, setTogglingActive] = useState(false);
    const [saveMessage, setSaveMessage] = useState('');
    const [saveError, setSaveError] = useState('');
    const [deleteTarget, setDeleteTarget] = useState<MonthlyPlan | null>(null);
    const [enableTarget, setEnableTarget] = useState<MonthlyPlan | null>(null);

    const dateFormat = asDateFormat(user?.date_format);
    const displayCurrency = user?.display_currency ?? 'NTD';
    const hidden = user?.net_worth_hidden ?? false;

    const activePlan = useMemo(
        () => plans.find(item => item.is_active) ?? null,
        [plans],
    );
    const sortedPlans = useMemo(
        () => [...plans].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
        [plans],
    );
    const selectedPlan = useMemo(
        () => (typeof selectedPlanId === 'number' ? plans.find(item => item.id === selectedPlanId) ?? null : null),
        [plans, selectedPlanId],
    );
    const plan = useMemo(
        () => selectedPlan ?? makeDefaultNewPlan(plans.length + 1),
        [selectedPlan, plans.length],
    );

    const syncDraftFromPlan = (loadedPlan: MonthlyPlan) => {
        setNameInput(loadedPlan.name);
        setPeriodInput(loadedPlan.period);
        setStartDateText(formatDate(loadedPlan.start_date, dateFormat));
        setIncomeMode(loadedPlan.income_mode);
        setManualIncomeInput(loadedPlan.manual_income != null ? String(loadedPlan.manual_income) : '');
        setDraftAllocations(toDraftAllocations(loadedPlan));
    };

    const selectSavedPlan = (loadedPlan: MonthlyPlan) => {
        setSelectedPlanId(loadedPlan.id ?? null);
        setPieBasis(loadedPlan.period);
        setSelectedCycle(null);
        syncDraftFromPlan(loadedPlan);
        setEditing(false);
        setSaveError('');
        setSaveMessage('');
    };

    const startNewPlan = (existingCount = plans.length, activateByDefault = activePlan === null, openEditor = true) => {
        const blank = makeDefaultNewPlan(existingCount + 1);
        setSelectedPlanId('new');
        setPieBasis(blank.period);
        setSelectedCycle(null);
        syncDraftFromPlan(blank);
        setDraftActivateOnCreate(activateByDefault);
        setOpenItemKey(null);
        setSettingsOpen(true);
        setEditing(openEditor);
        setSaveError('');
        setSaveMessage('');
    };

    /** Opens the editor on an unsaved copy; nothing is stored until it is created. */
    const duplicatePlan = (source: MonthlyPlan) => {
        startNewPlan(plans.length, false);
        syncDraftFromPlan({ ...source, name: `${source.name.slice(0, 95)} copy` });
    };

    useEffect(() => {
        let active = true;
        setPlanLoading(true);
        setPlanError('');
        Promise.all([planningApi.listPlans(), categoriesApi.list(), pocketsApi.list()])
            .then(([loadedPlans, cats, loadedPockets]) => {
                if (!active) return;
                setPlans(loadedPlans);
                setSavedCategories(cats.map(cat => cat.name));
                setPockets(loadedPockets);
                if (loadedPlans.length > 0) {
                    const initial = loadedPlans.find(item => item.is_active) ?? loadedPlans[0];
                    selectSavedPlan(initial);
                } else {
                    startNewPlan(0, true, false);
                }
            })
            .catch(err => {
                if (active) setPlanError(getApiError(err, 'Could not load plans.'));
            })
            .finally(() => {
                if (active) setPlanLoading(false);
            });
        return () => { active = false; };
        // selectSavedPlan/startNewPlan only use state setters and the date format at load time.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const { converted, missing } = useMemo(
        () => convertLedger(entries, displayCurrency, rates),
        [entries, displayCurrency, rates],
    );

    const today = todayIsoDate();
    const currentCycle = cycleIndexFor(plan.start_date, plan.period, today);
    const notStarted = plan.exists && currentCycle < 0;
    /** Only an enabled plan that has started has a report; any other plan shows just its contents. */
    const tracking = plan.exists && plan.is_active && !notStarted;
    const cycle = tracking ? selectedCycle ?? currentCycle : -1;

    const pocketChanges = useMemo(
        () => convertPocketChanges(pockets, banks, displayCurrency, rates),
        [pockets, banks, displayCurrency, rates],
    );
    const pocketRooms = useMemo(
        () => convertPocketRooms(pockets, banks, displayCurrency, rates),
        [pockets, banks, displayCurrency, rates],
    );
    const report = useMemo(
        () => computePlanReport(converted, plan, cycle, today, pocketChanges, pocketRooms),
        [converted, plan, cycle, today, pocketChanges, pocketRooms],
    );
    const pocketNames = useMemo(() => new Map(pockets.map(pocket => [pocket.id, pocket.name])), [pockets]);
    const pocketBanks = useMemo(() => summarizePocketBanks(pockets, banks, entries), [pockets, banks, entries]);
    /** The savings targets a plan item fills, each in its own currency. */
    const targetsOf = (pocketIds: number[]) => pocketBanks.flatMap(({ bank, pockets: own }) => own.flatMap(pocket => (
        pocket.goal != null && pocketIds.includes(pocket.id)
            ? [{ id: pocket.id, name: pocket.name, saved: pocket.amount, target: pocket.goal, currency: bank.currency }] : []
    )));
    /** Targets the enabled plan has filled and no longer asks for. */
    const reachedTargets = (activePlan?.allocations ?? [])
        .flatMap(item => targetsOf(item.pocket_ids ?? []))
        .filter(place => place.saved >= place.target);
    const kept = useMemo(
        () => keptPockets(pocketBanks, plan.allocations.flatMap(item => item.pocket_ids ?? [])),
        [pocketBanks, plan],
    );
    /** Set-aside money that was used while the enabled plan is not the one that fills it. */
    const refills = useMemo(() => {
        if (!activePlan) return [];
        const followed = new Set(activePlan.allocations.flatMap(item => item.pocket_ids ?? []));
        return pockets.filter(pocket => !followed.has(pocket.id) && needsRefill(pocket)).map(pocket => ({
            pocket,
            bank: banks.find(bank => bank.id === pocket.piggy_bank_id),
            plan: plans.find(item => item.allocations.some(allocation => allocation.pocket_ids?.includes(pocket.id))),
        }));
    }, [activePlan, pockets, banks, plans]);
    const bankNames = useMemo(() => new Map(banks.map(bank => [bank.id, bank.name])), [banks]);
    const pieSlices = useMemo(
        () => buildPlanPieSlices(plan, report.incomeBase, pieBasis, report.items.map(item => item.plannedFraction)),
        [plan, report, pieBasis],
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

    /** First day of the plan cycle that contains today. */
    const currentCycleStart = (target: MonthlyPlan) =>
        cycleStart(target.start_date, target.period, cycleIndexFor(target.start_date, target.period, today));

    /** A plan past its first cycle carries every cycle since its start date, so ask where to count from. */
    const requestEnable = (target: MonthlyPlan) => {
        if (cycleIndexFor(target.start_date, target.period, today) > 0) setEnableTarget(target);
        else void handleTogglePlanActive(target, true);
    };

    const handleTogglePlanActive = async (target: MonthlyPlan, nextActive: boolean, startDate?: string) => {
        if (target.id == null) return;
        setTogglingActive(true);
        setSaveError('');
        setSaveMessage('');
        try {
            const previousActive = activePlan;
            const updated = await planningApi.setPlanActive(target.id, nextActive, startDate);
            setPlans(current => current.map(item => {
                if (item.id === updated.id) return updated;
                return nextActive ? { ...item, is_active: false } : item;
            }));
            if (startDate) setSelectedCycle(null);
            if (nextActive) {
                setSaveMessage(
                    previousActive && previousActive.id !== updated.id
                        ? `Enabled "${updated.name}" (replaced "${previousActive.name}").`
                        : `Enabled "${updated.name}".`,
                );
            } else {
                setSaveMessage(`Disabled "${updated.name}". Your plan is kept and can be re-enabled anytime.`);
            }
        } catch (err) {
            setSaveError(getApiError(err, 'Could not update plan status.'));
        } finally {
            setTogglingActive(false);
        }
    };

    const handleConfirmDelete = async () => {
        if (!deleteTarget?.id) return;
        const targetId = deleteTarget.id;
        const targetName = deleteTarget.name;
        setDeleteTarget(null);
        setSaveError('');
        setSaveMessage('');
        try {
            await planningApi.deletePlan(targetId);
            const remaining = plans.filter(item => item.id !== targetId);
            setPlans(remaining);
            if (remaining.length > 0) {
                const next = remaining.find(item => item.is_active) ?? remaining[0];
                selectSavedPlan(next);
            } else {
                startNewPlan(0, true, false);
            }
            setSaveMessage(`Deleted "${targetName}".`);
        } catch (err) {
            setSaveError(getApiError(err, 'Could not delete plan.'));
        }
    };

    const money = (value: number) => (hidden ? '****' : formatMoney(value, displayCurrency));
    const bankMoney = (value: number, currency: string) => (hidden ? '****' : formatMoney(value, currency));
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

    /** What still keeps an item from being saved, or null when it is complete. */
    const itemProblem = (item: DraftAllocation): string | null => {
        const value = Number(item.value);
        if (!item.name.trim()) return 'needs a name';
        if (item.sizeType === 'percentage' && (!Number.isFinite(value) || value <= 0 || value > 100)) {
            return 'needs a percentage greater than 0 and up to 100';
        }
        if (item.sizeType === 'amount' && (!Number.isFinite(value) || value <= 0)) return 'needs an amount greater than 0';
        if (item.kind !== 'target') return null;
        if (item.piggyBankIds.length === 0 && item.pocketIds.length === 0) return 'needs a PiggyBank or target to save into';
        const overlaps = draftAllocations.some(other =>
            other.key !== item.key && other.kind === 'target' && targetsOverlap(item, other, pockets));
        return overlaps ? 'counts the same money as another target' : null;
    };

    const itemDetails = (item: DraftAllocation) => {
        const links = item.kind === 'target'
            ? item.piggyBankIds.map(id => bankNames.get(id) ?? `PiggyBank ${id}`)
            : item.categories;
        return [
            KIND_LABELS[item.kind],
            PERIOD_LABELS[item.period],
            links.join(', ') || (item.kind === 'cap' ? 'No linked categories' : ''),
        ].filter(Boolean).join(' · ');
    };

    const itemSize = (item: DraftAllocation) => {
        const value = Number(item.value);
        if (!item.value || !Number.isFinite(value)) return '—';
        return item.sizeType === 'amount' ? money(value) : `${value}%`;
    };

    const addBucket = () => {
        const key = makeDraftKey();
        setOpenItemKey(key);
        setDraftAllocations(current => [
            ...current,
            {
                key, name: '', kind: 'cap', period: periodInput, piggyBankIds: [], pocketIds: [],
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
                pocketIds: [],
            };
        }));
    };

    /** Deleted pockets also leave the loaded plans, as they do on the server. */
    const handlePocketsChange = (next: SavingsPocket[]) => {
        const ids = new Set(next.map(pocket => pocket.id));
        setPockets(next);
        setPlans(current => current.map(item => ({
            ...item,
            allocations: item.allocations.map(allocation => ({
                ...allocation,
                pocket_ids: allocation.pocket_ids?.filter(id => ids.has(id)),
            })),
        })));
    };

    /** A target follows whole PiggyBanks or pockets, so choosing one kind clears the other. */
    const togglePocketForBucket = (key: string, pocketId: number) => {
        setDraftAllocations(current => current.map(item => (item.key !== key ? item : {
            ...item,
            piggyBankIds: [],
            pocketIds: item.pocketIds.includes(pocketId)
                ? item.pocketIds.filter(id => id !== pocketId)
                : [...item.pocketIds, pocketId],
        })));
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
            key: makeDraftKey(), name, kind, period: periodInput, piggyBankIds: [], pocketIds: [],
            sizeType: 'percentage', value, categories, customCategory: '',
        });
        setDraftAllocations([
            item('Essentials', 'cap', '50', essentialsCats),
            item('Lifestyle', 'cap', '30', lifestyleCats),
            item('Savings', 'target', '20', []),
        ]);
        setOpenItemKey(null);
        setSaveError('');
        setSaveMessage('');
    };

    const handleSavePlan = async (event: React.FormEvent) => {
        event.preventDefault();
        setSaveError('');
        setSaveMessage('');

        const trimmedPlanName = nameInput.trim();
        if (!trimmedPlanName) {
            setSettingsOpen(true);
            setSaveError('Enter a plan name.');
            return;
        }

        const startDate = parseDate(startDateText, dateFormat);
        if (!startDate) {
            setSettingsOpen(true);
            setSaveError(`Enter a valid start date (${dateFormat}).`);
            return;
        }

        let manualIncome: number | null = null;
        if (incomeMode === 'manual') {
            if (!draftManualValid) {
                setSettingsOpen(true);
                setSaveError(`Enter a positive income goal per ${PERIOD_UNITS[periodInput]}.`);
                return;
            }
            manualIncome = draftManualIncome;
        } else if (hasFixedAmounts) {
            setSettingsOpen(true);
            setSaveError('Fixed amounts need an income goal. Switch Income to Income Goal or use percentages.');
            return;
        }

        const parsedAllocations: MonthlyPlanPayload['allocations'] = [];
        for (const [index, item] of draftAllocations.entries()) {
            const trimmedName = item.name.trim();
            const value = Number(item.value);
            const problem = itemProblem(item);
            if (problem) {
                setOpenItemKey(item.key);
                setSaveError(`${trimmedName ? `"${trimmedName}"` : `Item ${index + 1}`} ${problem}.`);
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
                pocket_ids: item.kind === 'target' ? item.pocketIds : [],
            });
        }

        if (draftTotalPct > 100) {
            setSaveError('Plan items cannot exceed 100% of income.');
            return;
        }

        const payload: MonthlyPlanPayload = {
            name: trimmedPlanName,
            period: periodInput,
            start_date: startDate,
            income_mode: incomeMode,
            manual_income: manualIncome,
            allocations: parsedAllocations,
        };

        setSaving(true);
        try {
            if (selectedPlanId === 'new' || !selectedPlan?.id) {
                const created = await planningApi.createPlan({
                    ...payload,
                    is_active: draftActivateOnCreate,
                });
                setPlans(current => (
                    created.is_active
                        ? current.map(item => ({ ...item, is_active: false }))
                        : current
                ).concat(created));
                setSelectedPlanId(created.id ?? null);
                setPieBasis(created.period);
                setSelectedCycle(null);
                syncDraftFromPlan(created);
                setEditing(false);
                setSaveMessage(
                    created.is_active
                        ? `Created and enabled "${created.name}".`
                        : `Created "${created.name}" (disabled).`,
                );
            } else {
                const updated = await planningApi.updatePlan(selectedPlan.id, payload);
                setPlans(current => current.map(item => (item.id === updated.id ? updated : item)));
                setPieBasis(updated.period);
                setSelectedCycle(null);
                syncDraftFromPlan(updated);
                setEditing(false);
                setSaveMessage(`Saved "${updated.name}".`);
            }
        } catch (err) {
            setSaveError(getApiError(err, 'Could not save plan.'));
        } finally {
            setSaving(false);
        }
    };

    useEffect(() => {
        if (openItemKey) document.getElementById(`plan-item-${openItemKey}`)?.scrollIntoView({ block: 'nearest' });
    }, [openItemKey]);

    const closeEditor = () => {
        setSaveError('');
        setEditing(false);
        if (selectedPlan) syncDraftFromPlan(selectedPlan);
        else if (plans.length > 0) selectSavedPlan(activePlan ?? plans[0]);
    };

    return (
        <main className="container page-layout-container with-floating-tools animate-fade-in planning-page">
            <header className="reports-header">
                <div>
                    <Link to="/" className="text-accent-primary">← Back</Link>
                    <h1 className="dashboard-title">Financial Planning</h1>
                    <p className="text-text-secondary">
                        Save multiple financial plans, enable one active plan at a time, or disable all plans without deleting them.
                    </p>
                </div>
                <div className="planning-header-controls">
                    {tracking && (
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
                    <button type="button" className="btn btn-secondary" onClick={openDialog}>
                        <NotebookPen size={16} aria-hidden="true" /> Finance Notes
                    </button>
                </div>
            </header>

            {(planLoading || ledgerLoading || ratesLoading) ? (
                <p className="text-muted">Loading plans…</p>
            ) : (planError || ledgerError) ? (
                <p className="text-danger" role="alert">{planError || ledgerError}</p>
            ) : (
                <>
                    {plans.length === 0 && (
                        <section className="glass-panel planning-empty-state mb-6" aria-label="No saved plans">
                            <Target size={36} className="text-accent-primary" aria-hidden="true" />
                            <h2 className="text-xl font-bold">Create your first financial plan</h2>
                            <p className="text-text-secondary">
                                Cap what you spend and set what you save as shares of your income.
                            </p>
                            <button type="button" className="btn btn-primary" onClick={() => startNewPlan(0, true)}>
                                <Plus size={16} aria-hidden="true" /> New Plan
                            </button>
                        </section>
                    )}

                    {plans.length > 0 && (
                        <section className="glass-panel planning-switcher-bar mb-6" aria-label="Saved financial plans">
                            <div className="planning-switcher-top">
                                <h2 className="text-xl font-bold">Plans</h2>
                                <button
                                    type="button"
                                    className="btn btn-secondary"
                                    onClick={() => startNewPlan(plans.length, activePlan === null)}
                                >
                                    <Plus size={16} aria-hidden="true" /> New Plan
                                </button>
                            </div>
                            <div className="planning-plan-cards" role="tablist" aria-label="Choose a saved plan">
                                {sortedPlans.map(item => {
                                    const isSelected = selectedPlanId === item.id;
                                    const plannedPct = item.allocations.reduce(
                                        (sum, allocation) => sum + allocationSharePct(allocation, item.manual_income, item.period), 0,
                                    );
                                    return (
                                        <button
                                            key={item.id}
                                            type="button"
                                            role="tab"
                                            aria-selected={isSelected}
                                            className={`planning-plan-card${isSelected ? ' is-selected' : ''}`}
                                            onClick={() => selectSavedPlan(item)}
                                        >
                                            <span className="planning-plan-card-top">
                                                <span className="planning-plan-card-name">{item.name}</span>
                                                <span className={`planning-status-pill ${item.is_active ? 'is-met' : 'is-pending'}`}>
                                                    {item.is_active ? 'Active' : 'Disabled'}
                                                </span>
                                            </span>
                                            <span className="planning-plan-card-meta">
                                                {PERIOD_LABELS[item.period]} · Starts {formatDate(item.start_date, dateFormat)}
                                            </span>
                                            <span className="planning-plan-card-meta">
                                                {item.allocations.length} {item.allocations.length === 1 ? 'item' : 'items'} · {Number(plannedPct.toFixed(2))}% planned
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                            {selectedPlan && (
                                <div className="planning-plan-actions" role="group" aria-label={`Actions for ${selectedPlan.name}`}>
                                    <button
                                        type="button"
                                        className={`btn ${selectedPlan.is_active ? 'btn-secondary' : 'btn-primary'}`}
                                        disabled={togglingActive}
                                        title={
                                            selectedPlan.is_active
                                                ? 'Disable this plan without deleting it'
                                                : activePlan
                                                    ? `Enable this plan (disables "${activePlan.name}")`
                                                    : 'Enable this plan'
                                        }
                                        onClick={() => (selectedPlan.is_active
                                            ? handleTogglePlanActive(selectedPlan, false)
                                            : requestEnable(selectedPlan))}
                                    >
                                        <Power size={16} aria-hidden="true" />
                                        {togglingActive
                                            ? 'Updating...'
                                            : selectedPlan.is_active
                                                ? 'Disable'
                                                : 'Enable'}
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-secondary"
                                        onClick={() => {
                                            syncDraftFromPlan(selectedPlan);
                                            setSaveError('');
                                            setSaveMessage('');
                                            setOpenItemKey(null);
                                            setSettingsOpen(false);
                                            setEditing(true);
                                        }}
                                    >
                                        <Pencil size={16} aria-hidden="true" /> Edit Plan
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-secondary"
                                        title="Start a new plan with the same items"
                                        onClick={() => duplicatePlan(selectedPlan)}
                                    >
                                        <Copy size={16} aria-hidden="true" /> Duplicate
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-secondary"
                                        aria-label={`Delete ${selectedPlan.name}`}
                                        title={`Delete ${selectedPlan.name}`}
                                        onClick={() => setDeleteTarget(selectedPlan)}
                                    >
                                        <Trash2 size={16} aria-hidden="true" />
                                    </button>
                                </div>
                            )}
                        </section>
                    )}

                    {missing.length > 0 && (
                        <p className="text-danger mb-4" role="alert">
                            Rate needed for {missing.join(', ')}. <Link to="/settings">Open Settings</Link>
                        </p>
                    )}

                    {saveMessage && <p className="mb-4 text-success" role="status">{saveMessage}</p>}
                    {saveError && !editing && <p className="mb-4 text-danger" role="alert">{saveError}</p>}

                    {selectedPlan && !selectedPlan.is_active && (
                        <div className="glass-panel planning-status-banner mb-6" role="status">
                            <p className="text-sm text-text-secondary">
                                {activePlan
                                    ? `This plan is disabled, so only its contents are shown. Your active plan is "${activePlan.name}".`
                                    : 'This plan is disabled, so only its contents are shown. Enable it to track income, spending, and savings.'}
                            </p>
                        </div>
                    )}

                    {reachedTargets.length > 0 && (
                        <div className="glass-panel planning-status-banner mb-6" role="status">
                            <p className="text-sm">
                                {reachedTargets.map(place => `"${place.name}"`).join(', ')} reached {reachedTargets.length === 1 ? 'its target' : 'their targets'}, so "{activePlan?.name}" no longer asks for {reachedTargets.length === 1 ? 'it' : 'them'}.
                                {' '}The freed amount shows as unplanned; you can enable another plan or give it to another item.
                            </p>
                        </div>
                    )}

                    {pocketBanks.filter(item => item.pockets.length > 0 && item.unassigned < 0).map(item => (
                        <div key={item.bank.id} className="glass-panel planning-status-banner is-alert mb-6" role="alert">
                            <p className="text-sm">
                                {item.bank.name} holds {bankMoney(-item.unassigned, item.bank.currency)} less than its targets
                                ({item.pockets.map(pocket => pocket.name).join(', ')}), so set-aside money has been used.
                            </p>
                        </div>
                    ))}

                    {refills.map(({ pocket, bank, plan: filler }) => (
                        <div key={pocket.id} className="glass-panel planning-status-banner is-alert mb-6" role="status">
                            <p className="text-sm">
                                "{pocket.name}" was full and is now {bankMoney((pocket.goal ?? 0) - pocket.amount, bank?.currency ?? displayCurrency)} below its target.
                                {filler && ` Enable "${filler.name}" to refill it first.`}
                            </p>
                        </div>
                    ))}

                    {plan.is_active && notStarted && (
                        <div className="glass-panel p-6 mb-8">
                            <p className="text-text-secondary">
                                This plan starts on {formatDate(plan.start_date, dateFormat)}. The report begins with its first cycle.
                            </p>
                        </div>
                    )}

                    {tracking && (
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
                            {report.incomeGoal ? (
                                <article className="glass-panel planning-kpi-card">
                                    <div className="planning-kpi-heading">
                                        <span className="planning-kpi-label">Income Goal</span>
                                        <span className={`planning-status-pill is-${report.incomeGoal.status === 'short' ? 'behind' : report.incomeGoal.status}`}>
                                            {INCOME_GOAL_LABELS[report.incomeGoal.status]}
                                        </span>
                                    </div>
                                    <strong className="planning-kpi-value">{money(report.incomeGoal.received)}</strong>
                                    <div className="planning-progress-track" aria-hidden="true">
                                        <div
                                            className={`planning-progress-fill is-${report.incomeGoal.status === 'short' ? 'behind' : report.incomeGoal.status}`}
                                            style={{ width: `${Math.min(100, (report.incomeGoal.received / report.incomeGoal.goal) * 100)}%` }}
                                        />
                                    </div>
                                    <span className="text-sm text-muted">
                                        of {money(report.incomeGoal.goal)}
                                        {report.incomeGoal.remaining > 0
                                            ? ` · ${money(report.incomeGoal.remaining)} ${report.incomeGoal.status === 'short' ? 'short' : 'to go'}`
                                            : report.incomeGoal.above > 0 ? ` · ${money(report.incomeGoal.above)} above` : ''}
                                    </span>
                                </article>
                            ) : (
                                <article className="glass-panel planning-kpi-card">
                                    <span className="planning-kpi-label">{plan.income_mode === 'manual' ? 'Income Goal' : 'Income'}</span>
                                    <strong className="planning-kpi-value">
                                        {plan.income_mode === 'manual' || tracking ? money(report.incomeBase) : 'Actual'}
                                    </strong>
                                    <span className="text-xs text-muted">
                                        {plan.income_mode === 'manual'
                                            ? `Per ${PERIOD_UNITS[plan.period]}`
                                            : tracking ? 'Actual this cycle' : 'Budgets follow the income of each cycle'}
                                    </span>
                                </article>
                            )}
                            {tracking && (
                                <article className="glass-panel planning-kpi-card">
                                    <span className="planning-kpi-label">Spent This Cycle</span>
                                    <strong className="planning-kpi-value">{money(report.cycleSpending)}</strong>
                                    <span className="text-xs text-muted">All spending, linked or not</span>
                                </article>
                            )}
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
                                showAmounts={report.incomeBase > 0}
                                displayPeriod={pieBasis}
                                onDisplayPeriodChange={setPieBasis}
                            />
                        </div>
                    )}

                    {plan.exists && (
                        <>
                            <div className="flex justify-between items-center mb-4 flex-wrap gap-3">
                                <h2 className="text-xl font-bold">{tracking ? 'This Cycle' : 'Plan Items'}</h2>
                            </div>

                            {report.items.length === 0 ? (
                                <div className="glass-panel p-6 mb-8">
                                    <p className="text-text-secondary">
                                        No plan items yet. Click Edit Plan to add caps and targets.
                                    </p>
                                </div>
                            ) : (
                                <section className="planning-bucket-grid mb-8" aria-label={tracking ? 'Plan items this cycle' : 'Plan items'}>
                                    {report.items.map(item => {
                                        const isTarget = item.kind === 'target';
                                        const fillPct = item.available > 0
                                            ? Math.min(100, Math.max(0, (item.cycleActual / item.available) * 100))
                                            : item.cycleActual > 0 ? 100 : 0;
                                        const ownCycle = rangeLabel(item.itemCycleStart, item.itemCycleEndExclusive);
                                        return (
                                            <article key={item.name} className="glass-panel planning-bucket-card">
                                                <div className="planning-bucket-header">
                                                    <h3 className="font-semibold text-lg">{item.name}</h3>
                                                    <span className={`planning-status-pill is-${tracking || item.status === 'full' ? item.status : 'pending'}`}>
                                                        {tracking || item.status === 'full' ? STATUS_LABELS[item.status] : isTarget ? 'Target' : 'Cap'}
                                                    </span>
                                                    <span className="planning-bucket-note text-xs text-muted">{sizeLabel(item)}</span>
                                                    {tracking && item.period !== plan.period && (
                                                        <span className="planning-bucket-note text-xs text-muted">{PERIOD_LABELS[item.period]} cycle: {ownCycle}</span>
                                                    )}
                                                </div>

                                                <div className="planning-bucket-body">
                                                    {tracking && (
                                                        <>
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
                                                                        {item.remaining > 0 ? `${money(item.remaining)} to go` : item.status === 'full' ? 'Nothing more to save' : item.ahead > 0 ? `${money(item.ahead)} ahead` : 'Target reached'}
                                                                    </span>
                                                                ) : (
                                                                    <span className={item.remaining < 0 ? 'text-danger text-sm' : 'text-text-secondary text-sm'}>
                                                                        {item.remaining >= 0 ? `${money(item.remaining)} left` : `${money(-item.remaining)} over`}
                                                                    </span>
                                                                )}
                                                                <span className="text-xs text-muted">
                                                                    {item.plannedFraction < 1
                                                                        ? `Usually ${money(item.cycleBudget)}`
                                                                        : item.carryIn === 0
                                                                        ? `${isTarget ? 'Target' : 'Budget'} ${money(item.cycleBudget)}`
                                                                        : isTarget
                                                                            ? `${money(item.cycleBudget)} ${item.carryIn > 0 ? '+' : '−'} ${money(Math.abs(item.carryIn))} ${item.carryIn > 0 ? 'owed' : 'saved ahead'}`
                                                                            : `${money(item.cycleBudget)} ${item.carryIn > 0 ? '+' : '−'} ${money(Math.abs(item.carryIn))} carried`}
                                                                </span>
                                                            </div>
                                                        </>
                                                    )}

                                                    {isTarget ? (
                                                        <>
                                                            <div className="planning-category-tags">
                                                                {item.piggyBankIds.map(id => (
                                                                    <span key={id} className="planning-category-tag">{bankNames.get(id) ?? `PiggyBank ${id}`}</span>
                                                                ))}
                                                                {item.pocketIds.map(id => (
                                                                    <span key={`pocket-${id}`} className="planning-category-tag">{pocketNames.get(id) ?? `Pocket ${id}`}</span>
                                                                ))}
                                                            </div>
                                                            {targetsOf(item.pocketIds).map(place => (
                                                                <div key={place.id} className="planning-item-target">
                                                                    <span className="planning-bucket-amounts">
                                                                        <span>{place.name} target</span>
                                                                        <strong>{bankMoney(place.saved, place.currency)}</strong>
                                                                    </span>
                                                                    <TargetProgress saved={place.saved} target={place.target} currency={place.currency} hidden={hidden} />
                                                                </div>
                                                            ))}
                                                        </>
                                                    ) : item.categories.length > 0 ? (
                                                        <div className="planning-category-tags">
                                                            {item.categories.map(cat => (
                                                                <span key={cat} className="planning-category-tag">{cat}</span>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <p className="text-xs text-muted mt-2">No categories linked; the whole budget is set aside.</p>
                                                    )}
                                                </div>
                                            </article>
                                        );
                                    })}

                                    {kept.map(({ pocket, bank, status }) => (
                                        <article key={`kept-${pocket.id}`} className="glass-panel planning-bucket-card planning-kept-card">
                                            <div className="planning-bucket-header">
                                                <h3 className="font-semibold text-lg">{pocket.name}</h3>
                                                <span className={`planning-status-pill ${status === 'used' ? 'is-over' : status === 'below' ? 'is-warning' : 'is-met'}`}>
                                                    {KEPT_LABELS[status]}
                                                </span>
                                                <span className="planning-bucket-note text-xs text-muted">Set aside; not available to this plan</span>
                                            </div>
                                            <div className="planning-bucket-body">
                                                <div className="planning-bucket-amounts">
                                                    <span>Kept: <strong>{bankMoney(pocket.amount, bank.currency)}</strong></span>
                                                    {pocket.goal != null && <span>Target: <strong>{bankMoney(pocket.goal, bank.currency)}</strong></span>}
                                                </div>
                                                <div className="planning-category-tags">
                                                    <span className="planning-category-tag">{bank.name}</span>
                                                </div>
                                            </div>
                                        </article>
                                    ))}

                                    {report.unmappedSpending > 0 && (
                                        <article className="glass-panel planning-bucket-card planning-unmapped-card">
                                            <div className="planning-bucket-header">
                                                <h3 className="font-semibold text-lg">Unlinked Spending</h3>
                                                <strong className="text-danger">{money(report.unmappedSpending)}</strong>
                                                <span className="planning-bucket-note text-xs text-muted">Categories not linked to any item</span>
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
                        </>
                    )}

                    {plans.length > 0 && (
                        <SavingsTargets
                            pockets={pockets}
                            banks={banks}
                            entries={entries}
                            hidden={hidden}
                            onChange={handlePocketsChange}
                        />
                    )}

                    {editing && (
                        <PlanEditorDialog
                            title={selectedPlanId === 'new' ? 'Create New Plan' : `Edit ${selectedPlan?.name ?? 'Plan'}`}
                            snapshot={JSON.stringify([
                                nameInput, periodInput, startDateText, incomeMode, manualIncomeInput,
                                draftActivateOnCreate, draftAllocations,
                            ])}
                            busy={saving}
                            error={saveError}
                            formId="plan-editor-form"
                            submitLabel={saving ? 'Saving...' : selectedPlanId === 'new' ? 'Create Plan' : 'Save Plan'}
                            submitDisabled={saving || draftTotalPct > 100}
                            onClose={closeEditor}
                            summary={(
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
                                            Fixed amounts need an income goal.
                                        </p>
                                    )}
                                </div>
                            )}
                        >
                            <form id="plan-editor-form" onSubmit={handleSavePlan} className="planning-editor-form">
                                <section className="planning-bucket-editor-card">
                                    <button
                                        type="button"
                                        className="planning-item-toggle"
                                        aria-expanded={settingsOpen}
                                        onClick={() => setSettingsOpen(open => !open)}
                                    >
                                        <ChevronDown size={18} aria-hidden="true" />
                                        <span className="planning-item-name">Plan Settings</span>
                                        <span className="planning-item-details">
                                            {!settingsOpen && [
                                                nameInput.trim() || 'Unnamed plan',
                                                PERIOD_LABELS[periodInput],
                                                `Starts ${startDateText || '—'}`,
                                                incomeMode === 'actual' ? 'Actual income' : `Income goal ${draftManualValid ? money(draftManualIncome) : '—'}`,
                                            ].join(' · ')}
                                        </span>
                                    </button>
                                    {settingsOpen && <div className="planning-item-body">
                                    <div>
                                        <div className="planning-editor-top">
                                            <div className="planning-field">
                                                <label htmlFor="plan-name-input" className="text-sm font-medium text-text-secondary">
                                                    Plan Name
                                                </label>
                                                <input
                                                    id="plan-name-input"
                                                    type="text"
                                                    maxLength={100}
                                                    className="input-field"
                                                    value={nameInput}
                                                    onChange={(e) => setNameInput(e.target.value)}
                                                    placeholder="e.g. Monthly Baseline"
                                                    required
                                                />
                                            </div>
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
                                        {selectedPlanId === 'new' && (
                                            <label className="planning-activate-checkbox mt-3">
                                                <input
                                                    type="checkbox"
                                                    checked={draftActivateOnCreate}
                                                    onChange={(e) => setDraftActivateOnCreate(e.target.checked)}
                                                />
                                                <span>
                                                    Enable this plan on save
                                                    {activePlan && draftActivateOnCreate
                                                        ? ` (will disable "${activePlan.name}")`
                                                        : ''}
                                                </span>
                                            </label>
                                        )}
                                    </div>

                                    <div className="planning-editor-top">
                                        <div className="planning-field">
                                            <span className="text-sm font-medium text-text-secondary">Income</span>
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
                                                    Income Goal
                                                </button>
                                            </div>
                                            <span className="text-xs text-muted">
                                                {incomeMode === 'actual'
                                                    ? 'All income recorded within each cycle.'
                                                    : 'Budgets use this amount every cycle, and the report tracks what you received against it.'}
                                            </span>
                                        </div>

                                        {incomeMode === 'manual' && (
                                            <div className="planning-field">
                                                <label htmlFor="manual-income-input" className="text-sm font-medium text-text-secondary">
                                                    Income Goal per {PERIOD_UNITS[periodInput]} ({displayCurrency})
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
                                    </div>}
                                </section>

                                <div className="planning-buckets-editor">
                                    <div className="flex justify-between items-center">
                                        <h3 className="font-semibold">Plan Items</h3>
                                        <button type="button" className="btn btn-secondary" onClick={addBucket}>
                                            <Plus size={16} aria-hidden="true" /> Add Item
                                        </button>
                                    </div>
                                    <button
                                        type="button"
                                        className="planning-help-toggle"
                                        aria-expanded={helpOpen}
                                        onClick={() => setHelpOpen(open => !open)}
                                    >
                                        How caps and targets work
                                    </button>
                                    {helpOpen && (
                                        <p className="text-sm text-text-secondary">
                                            A cap limits spending in its categories: unspent budget rolls over, overspending is deducted from the next cycle.
                                            A target counts how much the balance of its PiggyBanks grows, so it is highest right after payday and final when the cycle ends: a shortfall is added to the next cycle, extra savings are deducted from it.
                                            Each item can run on its own cycle, counted from the start date.
                                        </p>
                                    )}

                                    {draftAllocations.length === 0 && (
                                        <div className="planning-editor-header">
                                            <p className="text-sm text-muted">No items yet. Add one, or start from a common split.</p>
                                            <button type="button" className="btn btn-secondary planning-starter-btn" onClick={applyStarter503020}>
                                                <Sparkles size={16} aria-hidden="true" /> Apply 50 / 30 / 20 Starter
                                            </button>
                                        </div>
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
                                        const isOpen = openItemKey === bucket.key;
                                        const problem = itemProblem(bucket);

                                        return (
                                            <div key={bucket.key} id={`plan-item-${bucket.key}`} className="planning-bucket-editor-card">
                                                <button
                                                    type="button"
                                                    className="planning-item-toggle"
                                                    aria-expanded={isOpen}
                                                    onClick={() => setOpenItemKey(isOpen ? null : bucket.key)}
                                                >
                                                    <ChevronDown size={18} aria-hidden="true" />
                                                    <span className="planning-item-name">{bucket.name.trim() || `Item ${index + 1}`}</span>
                                                    <span className={`planning-item-details${problem && !isOpen ? ' text-danger' : ''}`}>
                                                        {isOpen ? '' : problem ? `This item ${problem}` : itemDetails(bucket)}
                                                    </span>
                                                    <strong className="planning-item-size">{itemSize(bucket)}</strong>
                                                </button>
                                                {isOpen && <div className="planning-item-body">
                                                    <div className="planning-bucket-editor-row">
                                                        <div className="planning-field">
                                                            <label htmlFor={`bucket-name-${bucket.key}`} className="text-xs text-muted">
                                                                Name
                                                            </label>
                                                            <input
                                                                id={`bucket-name-${bucket.key}`}
                                                                type="text"
                                                                maxLength={100}
                                                                className="input-field"
                                                                value={bucket.name}
                                                                onChange={(e) => updateBucket(bucket.key, { name: e.target.value })}
                                                                placeholder="e.g. Rental"
                                                                autoFocus={!bucket.name && !bucket.value}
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
                                                                PiggyBanks this target saves into (saved is how much their balance grows, not counting targets inside them)
                                                            </span>
                                                            {banks.length === 0 ? (
                                                                <p className="text-xs text-muted">No PiggyBanks yet.</p>
                                                            ) : (
                                                                <div className="planning-category-chips">
                                                                    {banks.map(piggy => {
                                                                        const active = bucket.piggyBankIds.includes(piggy.id);
                                                                        const links = { piggyBankIds: [piggy.id], pocketIds: [] };
                                                                        const takenBy = draftAllocations.find(other =>
                                                                            other.key !== bucket.key && other.kind === 'target' && targetsOverlap(links, other, pockets));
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
                                                            {pockets.length > 0 && (
                                                                <>
                                                                    <span className="text-xs text-muted planning-pocket-label">
                                                                        Or fill targets for one purpose instead (saved is how much you add; it stops when they are full)
                                                                    </span>
                                                                    <div className="planning-category-chips">
                                                                        {pockets.map(pocket => {
                                                                            const active = bucket.pocketIds.includes(pocket.id);
                                                                            const links = { piggyBankIds: [], pocketIds: [pocket.id] };
                                                                            const takenBy = draftAllocations.find(other =>
                                                                                other.key !== bucket.key && other.kind === 'target' && targetsOverlap(links, other, pockets));
                                                                            return (
                                                                                <button
                                                                                    key={pocket.id}
                                                                                    type="button"
                                                                                    disabled={!active && Boolean(takenBy)}
                                                                                    title={!active && takenBy ? `Already counted by ${takenBy.name || 'another target'}` : undefined}
                                                                                    aria-pressed={active}
                                                                                    className={`planning-chip${active ? ' is-selected' : ''}`}
                                                                                    onClick={() => togglePocketForBucket(bucket.key, pocket.id)}
                                                                                >
                                                                                    {pocket.name} ({bankNames.get(pocket.piggy_bank_id) ?? 'PiggyBank'})
                                                                                </button>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                </>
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
                                                </div>}
                                            </div>
                                        );
                                    })}
                                </div>
                            </form>
                        </PlanEditorDialog>
                    )}
                </>
            )}

            <ConfirmModal
                isOpen={deleteTarget !== null}
                title="Delete Plan"
                message={deleteTarget ? `Delete "${deleteTarget.name}" permanently?` : ''}
                variant="danger"
                confirmText="Delete"
                onConfirm={handleConfirmDelete}
                onCancel={() => setDeleteTarget(null)}
            />

            <ConfirmModal
                isOpen={enableTarget !== null}
                title={enableTarget ? `Enable "${enableTarget.name}"` : ''}
                message={enableTarget
                    ? `This plan has been counting since ${formatDate(enableTarget.start_date, dateFormat)}, including cycles when it was disabled. Starting fresh clears everything carried over.`
                    : ''}
                variant="info"
                confirmText={enableTarget ? `Start fresh from ${formatDate(currentCycleStart(enableTarget), dateFormat)}` : ''}
                onConfirm={() => {
                    if (enableTarget) void handleTogglePlanActive(enableTarget, true, currentCycleStart(enableTarget));
                    setEnableTarget(null);
                }}
                alternateText={enableTarget ? `Keep start ${formatDate(enableTarget.start_date, dateFormat)}` : ''}
                onAlternate={() => {
                    if (enableTarget) void handleTogglePlanActive(enableTarget, true);
                    setEnableTarget(null);
                }}
                onCancel={() => setEnableTarget(null)}
            />

            <FloatingTools />
        </main>
    );
};
