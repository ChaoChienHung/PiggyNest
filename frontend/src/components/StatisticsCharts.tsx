import { useEffect, useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis, type MouseHandlerDataParam } from 'recharts';
import { useAuth } from '../context/useAuth';
import { useRates } from '../context/useRates';
import { useLedgerEntries, type LedgerEntriesState } from '../context/useLedgerEntries';
import { asDateFormat, formatDate, formatMonth, formatPeriod, isoDatePart, parseDate } from '../utils/dates';
import { convertLedger, matchesRecurringScope, periodKey, summarizePeriods, summarizeRecurringRules, type ConvertedEntry, type RecurringScope } from '../utils/ledgerAnalytics';
import { recurringApi } from '../api/recurring';
import type { RecurringRule } from '../types';
import { periodDays, pointPositions, zoomedTimeframe, type Timeframe } from '../utils/chartZoom';
import { formatMoney } from '../utils/money';
import { rateSummary } from '../utils/currency';
import { ThemedSelect } from './ThemedSelect';
import { ExpenseCategoryChart } from './ExpenseCategoryChart';
import { FilterPicker } from './FilterPicker';
import { FilterToggle } from './FilterToggle';
import { DateTextField } from './DateTextField';
import { ZoomableChart } from './ZoomableChart';
import { PeriodTransactionsModal } from './PeriodTransactionsModal';

interface StatisticsChartsProps {
    lockedBankId?: number;
    ledger?: LedgerEntriesState;
    onOpenSettings?: () => void;
}

export const StatisticsCharts = ({ lockedBankId, ledger, onOpenSettings }: StatisticsChartsProps) => {
    const { user } = useAuth();
    const { rates, isLoading: ratesLoading } = useRates();
    const internalLedger = useLedgerEntries(lockedBankId, !ledger);
    const { banks, entries, loading, error } = ledger ?? internalLedger;
    const isSingleBank = lockedBankId !== undefined;
    const lockedBank = isSingleBank ? banks.find(bank => bank.id === lockedBankId) ?? null : null;

    const [timeframe, setTimeframe] = useState<Timeframe>('month');
    // What to go back to, one entry per zoom.
    const [zooms, setZooms] = useState<{ fromText: string; toText: string; timeframe: Timeframe }[]>([]);
    const [lineMetric, setLineMetric] = useState<'balance' | 'income' | 'expense'>('balance');
    const [selectedIds, setSelectedIds] = useState<number[] | null>(null);
    const [categories, setCategories] = useState<string[] | null>(null);
    const [fromText, setFromText] = useState('');
    const [toText, setToText] = useState('');
    const [from, setFrom] = useState<string | null>(null);
    const [to, setTo] = useState<string | null>(null);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [inspectedPeriod, setInspectedPeriod] = useState<string | null>(null);
    const [scope, setScope] = useState<RecurringScope>('all');
    const [reportInCharged, setReportInCharged] = useState(false);
    const [rules, setRules] = useState<RecurringRule[]>([]);

    useEffect(() => {
        let active = true;
        recurringApi.list()
            .then(loaded => { if (active) setRules(loaded); })
            .catch(err => console.error('Could not load recurring schedules', err));
        return () => { active = false; };
    }, []);

    const displayCurrency = user?.display_currency ?? 'NTD';
    const effectiveCurrency = isSingleBank && lockedBank ? lockedBank.currency : displayCurrency;
    const dateFormat = asDateFormat(user?.date_format);
    const selected = isSingleBank
        ? (lockedBank ? [lockedBank.id] : [])
        : (selectedIds ?? banks.map(bank => bank.id));

    const parsedFrom = fromText.trim() ? parseDate(fromText, dateFormat) : null;
    const parsedTo = toText.trim() ? parseDate(toText, dateFormat) : null;
    const rangeError = fromText.trim() && !parsedFrom ? `Start date must use ${dateFormat}.`
        : toText.trim() && !parsedTo ? `End date must use ${dateFormat}.`
        : parsedFrom && parsedTo && parsedFrom > parsedTo ? 'Start date must be on or before end date.' : '';
    const applyRange = (nextFrom: string, nextTo: string) => {
        setFromText(nextFrom);
        setToText(nextTo);
        const start = nextFrom.trim() ? parseDate(nextFrom, dateFormat) : null;
        const end = nextTo.trim() ? parseDate(nextTo, dateFormat) : null;
        if ((!nextFrom.trim() || start) && (!nextTo.trim() || end) && (!start || !end || start <= end)) {
            setFrom(start);
            setTo(end);
        }
    };

    const editRange = (nextFrom: string, nextTo: string) => {
        setZooms([]);
        applyRange(nextFrom, nextTo);
    };

    const scopedEntries = entries.filter(entry => selected.includes(entry.bank.id));
    let converted: ConvertedEntry[];
    let missing: string[] = [];
    if (isSingleBank) {
        converted = scopedEntries.map(entry => ({
            ...entry,
            amount: entry.transaction.amount,
            day: isoDatePart(entry.transaction.date),
        }));
    } else {
        const result = convertLedger(scopedEntries, displayCurrency, rates);
        converted = result.converted;
        missing = result.missing;
    }

    const categoryOptions = [...new Set(scopedEntries.map(entry => entry.transaction.category || ''))].sort();
    const selectedCategories = categories ?? categoryOptions;
    const { periods } = summarizePeriods(converted, timeframe, from, to, selectedCategories, scope);
    const ruleSummaries = scope === 'one-time' ? [] : summarizeRecurringRules(converted, from, to, selectedCategories);
    const rulesById = new Map(rules.map(rule => [rule.id, rule]));

    const chartData = periods.map(row => {
        const [y, m = 1, d = 1] = row.period.split('-').map(Number);
        return {
            ...row,
            t: Date.UTC(y, m - 1, d),
            balance: Math.round(row.balance * 100) / 100,
            income: Math.round(row.income * 100) / 100,
            expense: Math.round(row.expense * 100) / 100,
            recurringIncome: Math.round(row.recurringIncome * 100) / 100,
            oneTimeIncome: Math.round((row.income - row.recurringIncome) * 100) / 100,
            recurringExpense: Math.round(row.recurringExpense * 100) / 100,
            oneTimeExpense: Math.round((row.expense - row.recurringExpense) * 100) / 100,
        };
    });

    // Tick at the start of each month in range on daily scale, thinned to at most ~8 labels.
    const monthTicks: number[] = [];
    if (timeframe === 'day' && chartData.length > 0) {
        const first = new Date(chartData[0].t);
        const last = chartData[chartData.length - 1].t;
        for (let y = first.getUTCFullYear(), m = first.getUTCMonth() + 1; ; m++) {
            if (m > 11) { y++; m = 0; }
            const tick = Date.UTC(y, m, 1);
            if (tick > last) break;
            monthTicks.push(tick);
        }
    }
    const tickStep = Math.max(1, Math.ceil(monthTicks.length / 8));
    const xTicks = monthTicks.length >= 2 ? monthTicks.filter((_, i) => i % tickStep === 0) : undefined;
    const formatMonthTick = (t: number) => {
        const date = new Date(t);
        return xTicks
            ? formatMonth(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`, dateFormat)
            : formatDate(date.toISOString(), dateFormat);
    };

    const categoryTotals: Record<string, number> = {};
    for (const row of periods) for (const [name, amount] of Object.entries(row.categoryExpenses)) {
        categoryTotals[name] = (categoryTotals[name] || 0) + amount;
    }
    const categoryData = Object.entries(categoryTotals)
        .map(([name, value]) => ({ name, value }))
        .filter(item => item.value > 0)
        .sort((a, b) => b.value - a.value);

    const totalIncome = periods.reduce((sum, row) => sum + row.income, 0);
    const totalExpense = periods.reduce((sum, row) => sum + row.expense, 0);
    const endingBalance = chartData.length > 0 ? chartData[chartData.length - 1].balance : 0;
    const ratesTitle = isSingleBank
        ? undefined
        : rateSummary(banks.filter(bank => selected.includes(bank.id)).map(bank => bank.currency), displayCurrency, rates);

    const lineColor = lineMetric === 'expense' ? '#ff8da1' : '#f4b740';
    const scaleLabel = timeframe === 'day' ? 'Daily' : timeframe === 'month' ? 'Monthly' : 'Yearly';
    const baseMetricLabel = lineMetric === 'balance' ? 'Running Balance' : lineMetric === 'income' ? 'Income' : 'Expenses';
    const scopeLabel = scope === 'recurring' ? 'Recurring' : scope === 'one-time' ? 'One-time' : '';
    const metricLabel = scopeLabel ? `${baseMetricLabel} (${scopeLabel})` : baseMetricLabel;
    const totalRecurringExpense = periods.reduce((sum, row) => sum + row.recurringExpense, 0);
    const totalRecurringIncome = periods.reduce((sum, row) => sum + row.recurringIncome, 0);
    const showRecurringSplit = scope === 'all' && (totalRecurringExpense > 0 || totalRecurringIncome > 0);
    const cadenceLabel = (rule: RecurringRule) => rule.interval === 1 ? rule.frequency : `every ${rule.interval} ${rule.frequency}`;
    const ruleLabel = (ruleId: number) => {
        const rule = rulesById.get(ruleId);
        return rule?.description || rule?.category || `Schedule #${ruleId}`;
    };

    const handleChartClick = (state: MouseHandlerDataParam) => {
        if (state.activeTooltipIndex !== undefined && state.activeTooltipIndex !== null) {
            const idx = Number(state.activeTooltipIndex);
            if (Number.isInteger(idx) && idx >= 0 && idx < chartData.length) {
                setInspectedPeriod(chartData[idx].period);
                return;
            }
        }
        if (typeof state.activeLabel === 'number') {
            const match = chartData.find(row => row.t === state.activeLabel);
            if (match) setInspectedPeriod(match.period);
        } else if (typeof state.activeLabel === 'string' && chartData.some(row => row.period === state.activeLabel)) {
            setInspectedPeriod(state.activeLabel);
        }
    };

    const zoomTo = (first: number, last: number) => {
        // One day cannot be shown any closer.
        if (timeframe === 'day' && first === last) return;
        const days = periodDays(chartData[first].period, chartData[last].period, timeframe, from, to);
        setZooms(current => [...current, { fromText, toText, timeframe }]);
        applyRange(formatDate(days.from, dateFormat), formatDate(days.to, dateFormat));
        setTimeframe(zoomedTimeframe(timeframe, last - first + 1));
    };
    const zoomOut = () => {
        const previous = zooms[zooms.length - 1];
        setZooms(zooms.slice(0, -1));
        applyRange(previous.fromText, previous.toText);
        setTimeframe(previous.timeframe);
    };
    const zoomProps = {
        onZoom: zoomTo,
        onZoomOut: zooms.length > 0 ? zoomOut : undefined,
        rangeLabel: (first: number, last: number) => [...new Set([first, last])]
            .map(index => formatPeriod(chartData[index].period, timeframe, dateFormat)).join(' – '),
    };
    const times = chartData.map(row => row.t);
    const barPositions = pointPositions(times, 'bars');

    const inspectedIndex = inspectedPeriod ? chartData.findIndex(row => row.period === inspectedPeriod) : -1;
    const inspectedRow = inspectedIndex >= 0 ? chartData[inspectedIndex] : null;
    const inspectedEntries = inspectedRow
        ? converted
            .filter(entry =>
                (!from || entry.day >= from)
                && (!to || entry.day <= to)
                && (!selectedCategories.length || selectedCategories.includes(entry.transaction.category || ''))
                && matchesRecurringScope(entry, scope)
                && periodKey(entry.day, timeframe) === inspectedRow.period,
            )
            .map(entry => ({
                transaction: entry.transaction,
                bankId: entry.bank.id,
                bankName: entry.bank.name,
                bankCurrency: entry.bank.currency,
                ...(isSingleBank ? {} : { convertedAmount: entry.amount }),
            }))
        : [];

    if (loading || (!isSingleBank && ratesLoading)) {
        return <div className="glass-panel p-6 mb-8 text-muted">Loading analytics…</div>;
    }
    if (isSingleBank && !lockedBank) {
        return <div className="glass-panel p-6 mb-8 text-muted">PiggyBank not found.</div>;
    }

    return <section className={`glass-panel p-6 mb-8 animate-fade-in analytics-panel${filtersOpen ? '' : ' is-collapsed'}`} aria-label="Financial analytics">
        <div className="analytics-heading">
            <h2 className="text-xl font-bold">{lockedBank ? `${lockedBank.name} Analytics` : 'Financial Analytics'}</h2>
            <div className="analytics-heading-actions">
                <ThemedSelect
                    ariaLabel="View scale"
                    className="analytics-select"
                    value={timeframe}
                    onChange={value => setTimeframe(value as 'day' | 'month' | 'year')}
                    options={[
                        { value: 'day', label: 'Daily' },
                        { value: 'month', label: 'Monthly' },
                        { value: 'year', label: 'Yearly' },
                    ]}
                />
                <ThemedSelect
                    ariaLabel="Analytics metric"
                    className="analytics-select"
                    value={lineMetric}
                    onChange={value => setLineMetric(value as 'balance' | 'income' | 'expense')}
                    options={[
                        { value: 'balance', label: 'Running Balance' },
                        { value: 'income', label: 'Income' },
                        { value: 'expense', label: 'Expenses' },
                    ]}
                />
                <ThemedSelect
                    ariaLabel="Transactions included"
                    className="analytics-select"
                    value={scope}
                    onChange={value => { setScope(value as RecurringScope); setInspectedPeriod(null); }}
                    options={[
                        { value: 'all', label: 'All entries' },
                        { value: 'recurring', label: 'Recurring only' },
                        { value: 'one-time', label: 'One-time only' },
                    ]}
                />
            </div>
        </div>
        {error && <p role="alert" className="text-danger">{error}</p>}
        <FilterToggle open={filtersOpen} onToggle={() => setFiltersOpen(current => !current)} controls="analytics-filters"
            active={[!isSingleBank && selectedIds !== null, categories !== null, !!from || !!to].filter(Boolean).length} />
        <div id="analytics-filters" className={`analytics-picker-row${isSingleBank ? ' analytics-picker-row--single' : ''}`}>
            {!isSingleBank && (
                <FilterPicker
                    label="PiggyBanks"
                    options={banks.map(bank => ({ value: bank.id, label: `${bank.name} (${bank.currency})` }))}
                    selected={selected}
                    onChange={values => { setSelectedIds(values); setCategories(null); }}
                    emptyLabel="None"
                    clearLabel="Clear all"
                />
            )}
            <FilterPicker
                label="Categories"
                options={categoryOptions.map(category => ({ value: category, label: category || 'Uncategorized' }))}
                selected={selectedCategories}
                onChange={setCategories}
                emptyLabel="None"
                allLabel="All categories"
                clearLabel="Clear"
            />
        </div>
        <div className="analytics-date-filter">
            <DateTextField
                id="analytics-date-from"
                label={`From (${dateFormat})`}
                value={fromText}
                onChange={value => editRange(value, toText)}
                dateFormat={dateFormat}
                invalid={!!rangeError}
            />
            <DateTextField
                id="analytics-date-to"
                label={`To (${dateFormat})`}
                value={toText}
                onChange={value => editRange(fromText, value)}
                dateFormat={dateFormat}
                invalid={!!rangeError}
            />
            {rangeError && <span className="text-sm text-danger" role="alert">{rangeError}</span>}
        </div>
        {selected.length === 0 ? <p className="text-muted text-center p-8">Select a PiggyBank to see analytics.</p>
            : selectedCategories.length === 0 && categoryOptions.length > 0 ? <p className="text-muted text-center p-8">Select a category to see analytics.</p>
            : missing.length > 0 ? <p className="text-danger p-4">Rate needed for {missing.join(', ')}.{' '}
                {onOpenSettings && <button type="button" className="networth-settings-link" onClick={onOpenSettings}>Open Settings</button>}
            </p>
            : chartData.length === 0 ? <p className="text-muted text-center p-8">{scope === 'recurring'
                ? 'No recurring transactions in this date range.'
                : scope === 'one-time' ? 'No one-time transactions in this date range.'
                : 'No transactions in this date range.'}</p>
            : <>
                <div className="analytics-summary-grid" role="region" aria-label="Period totals">
                    <div className="analytics-summary-card" title={ratesTitle}>
                        <span className="analytics-summary-label">Ending Balance</span>
                        <strong className="analytics-summary-value">{formatMoney(endingBalance, effectiveCurrency)}</strong>
                    </div>
                    <div className="analytics-summary-card analytics-summary-card--income" title={ratesTitle}>
                        <span className="analytics-summary-label">Income</span>
                        <strong className="analytics-summary-value">{formatMoney(totalIncome, effectiveCurrency)}</strong>
                    </div>
                    <div className="analytics-summary-card analytics-summary-card--spending" title={ratesTitle}>
                        <span className="analytics-summary-label">Spending</span>
                        <strong className="analytics-summary-value">{formatMoney(totalExpense, effectiveCurrency)}</strong>
                    </div>
                </div>
                <ZoomableChart
                    {...zoomProps}
                    className="analytics-chart"
                    label={`${metricLabel} in ${effectiveCurrency}`}
                    title={ratesTitle}
                    positions={pointPositions(times, timeframe === 'day' ? 'time' : 'points')}
                >
                    <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                            // A scale change swaps the axis type; an open tooltip must not keep the old label.
                            key={timeframe}
                            data={chartData}
                            margin={{ top: 44, right: 24, left: 12, bottom: 5 }}
                            onClick={handleChartClick}
                            style={{ cursor: 'pointer' }}
                        >
                            <defs>
                                <linearGradient id="analytics-area-fill" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor={lineColor} stopOpacity={0.28} />
                                    <stop offset="100%" stopColor={lineColor} stopOpacity={0.02} />
                                </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="4 4" stroke="var(--chart-grid)" vertical={false} />
                            {timeframe === 'day' ? (
                                <XAxis
                                    dataKey="t"
                                    type="number"
                                    scale="time"
                                    domain={['dataMin', 'dataMax']}
                                    ticks={xTicks}
                                    tickFormatter={formatMonthTick}
                                    minTickGap={24}
                                    stroke="var(--chart-axis)"
                                    style={{ fontSize: '0.85rem', fontWeight: 600 }}
                                />
                            ) : (
                                <XAxis
                                    dataKey="period"
                                    tickFormatter={value => formatPeriod(String(value), timeframe, dateFormat)}
                                    minTickGap={24}
                                    stroke="var(--chart-axis)"
                                    style={{ fontSize: '0.85rem', fontWeight: 600 }}
                                />
                            )}
                            <YAxis stroke="var(--chart-axis)" style={{ fontSize: '0.85rem', fontWeight: 600 }} width={56} />
                            <Tooltip
                                labelFormatter={(value) => timeframe === 'day'
                                    ? formatDate(new Date(Number(value)).toISOString(), dateFormat)
                                    : formatPeriod(String(value), timeframe, dateFormat)}
                                formatter={(value) => formatMoney(Number(value), effectiveCurrency)}
                                contentStyle={{
                                    backgroundColor: 'var(--chart-tooltip-bg)',
                                    border: '2px solid var(--glass-border)',
                                    borderRadius: '16px',
                                    boxShadow: '0 8px 24px rgba(255, 141, 161, 0.1)',
                                    color: 'var(--text-primary)',
                                }}
                            />
                            <Legend wrapperStyle={{ paddingTop: '10px' }} />
                            <Area
                                type="monotone"
                                dataKey={lineMetric}
                                name={metricLabel}
                                stroke={lineColor}
                                strokeWidth={2.5}
                                fill="url(#analytics-area-fill)"
                                dot={false}
                                activeDot={{ r: 6, strokeWidth: 2, stroke: '#fff', fill: lineColor, style: { cursor: 'pointer' } }}
                            />
                        </AreaChart>
                    </ResponsiveContainer>
                </ZoomableChart>
                <p className="analytics-chart-hint">Click a point or bar to see its transactions. Hold and drag across a chart to zoom in.</p>
                <div className="analytics-pies">
                    <div>
                        <h3 className="text-center font-semibold mb-4 text-text-secondary">{scaleLabel} Summary</h3>
                        <ZoomableChart {...zoomProps} className="analytics-pie-chart" positions={barPositions}
                            label={`${scaleLabel} income and spending in ${effectiveCurrency}`}>
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart
                                    data={chartData}
                                    margin={{ top: 44, right: 20, left: 10, bottom: 5 }}
                                    onClick={handleChartClick}
                                    style={{ cursor: 'pointer' }}
                                >
                                    <CartesianGrid strokeDasharray="4 4" stroke="var(--chart-grid)" />
                                    <XAxis
                                        dataKey="period"
                                        minTickGap={24}
                                        tickFormatter={value => formatPeriod(String(value), timeframe, dateFormat)}
                                        stroke="var(--chart-axis)"
                                        style={{ fontSize: '0.8rem', fontWeight: 600 }}
                                    />
                                    <YAxis stroke="var(--chart-axis)" style={{ fontSize: '0.8rem', fontWeight: 600 }} />
                                    <Tooltip
                                        labelFormatter={value => formatPeriod(String(value), timeframe, dateFormat)}
                                        formatter={(value) => formatMoney(Number(value), effectiveCurrency)}
                                        cursor={{ fill: 'rgba(255, 141, 161, 0.06)' }}
                                        contentStyle={{
                                            backgroundColor: 'var(--chart-tooltip-bg)',
                                            border: '2px solid var(--glass-border)',
                                            borderRadius: '16px',
                                            color: 'var(--text-primary)',
                                        }}
                                    />
                                    <Legend />
                                    <Bar dataKey="income" name="Income" fill="#ffd166" radius={[6, 6, 0, 0]} maxBarSize={35} />
                                    <Bar dataKey="expense" name="Expenses" fill="#ff8da1" radius={[6, 6, 0, 0]} maxBarSize={35} />
                                </BarChart>
                            </ResponsiveContainer>
                        </ZoomableChart>
                    </div>
                    <div>
                        <ExpenseCategoryChart data={categoryData} currency={effectiveCurrency} />
                    </div>
                </div>
                {showRecurringSplit && (
                    <div className="analytics-recurring-section">
                        <h3 className="text-center font-semibold mb-4 text-text-secondary">Recurring vs One-time</h3>
                        <ZoomableChart
                            {...zoomProps}
                            className="analytics-pie-chart"
                            label={`Recurring and one-time income and spending per period in ${effectiveCurrency}`}
                            positions={barPositions}
                        >
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart
                                    data={chartData}
                                    margin={{ top: 44, right: 20, left: 10, bottom: 5 }}
                                    onClick={handleChartClick}
                                    style={{ cursor: 'pointer' }}
                                >
                                    <CartesianGrid strokeDasharray="4 4" stroke="var(--chart-grid)" />
                                    <XAxis
                                        dataKey="period"
                                        minTickGap={24}
                                        tickFormatter={value => formatPeriod(String(value), timeframe, dateFormat)}
                                        stroke="var(--chart-axis)"
                                        style={{ fontSize: '0.8rem', fontWeight: 600 }}
                                    />
                                    <YAxis stroke="var(--chart-axis)" style={{ fontSize: '0.8rem', fontWeight: 600 }} />
                                    <Tooltip
                                        labelFormatter={value => formatPeriod(String(value), timeframe, dateFormat)}
                                        formatter={(value) => formatMoney(Number(value), effectiveCurrency)}
                                        cursor={{ fill: 'rgba(255, 141, 161, 0.06)' }}
                                        contentStyle={{
                                            backgroundColor: 'var(--chart-tooltip-bg)',
                                            border: '2px solid var(--glass-border)',
                                            borderRadius: '16px',
                                            color: 'var(--text-primary)',
                                        }}
                                    />
                                    <Legend />
                                    <Bar dataKey="recurringIncome" name="Recurring income" stackId="income" fill="#f4b740" maxBarSize={35} />
                                    <Bar dataKey="oneTimeIncome" name="One-time income" stackId="income" fill="#ffe3a3" radius={[6, 6, 0, 0]} maxBarSize={35} />
                                    <Bar dataKey="recurringExpense" name="Recurring spending" stackId="expense" fill="#ff5e7e" maxBarSize={35} />
                                    <Bar dataKey="oneTimeExpense" name="One-time spending" stackId="expense" fill="#ffc2d1" radius={[6, 6, 0, 0]} maxBarSize={35} />
                                </BarChart>
                            </ResponsiveContainer>
                        </ZoomableChart>
                        <p className="analytics-chart-hint">
                            Recurring share: {totalIncome > 0 ? Math.round(totalRecurringIncome / totalIncome * 100) : 0}% of income,{' '}
                            {totalExpense > 0 ? Math.round(totalRecurringExpense / totalExpense * 100) : 0}% of spending.
                        </p>
                    </div>
                )}
                {ruleSummaries.length > 0 && (
                    <div className="analytics-recurring-section" role="region" aria-label="Recurring schedules report">
                        <h3 className="text-center font-semibold mb-4 text-text-secondary">Recurring Schedules</h3>
                        {ruleSummaries.some(row => row.originalCurrency) && (
                            <div className="analytics-report-currency">
                                <ThemedSelect
                                    ariaLabel="Recurring report currency"
                                    className="analytics-select"
                                    value={reportInCharged ? 'charged' : 'ledger'}
                                    onChange={value => setReportInCharged(value === 'charged')}
                                    options={[
                                        { value: 'ledger', label: `In ${effectiveCurrency}` },
                                        { value: 'charged', label: 'In charged currency' },
                                    ]}
                                />
                            </div>
                        )}
                        <div className="analytics-table-wrap">
                            <table className="analytics-table">
                                <thead>
                                    <tr>
                                        <th scope="col">Schedule</th>
                                        <th scope="col" className="is-number">Posted</th>
                                        <th scope="col" className="is-number">Total</th>
                                        <th scope="col" className="is-optional">Last posted</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {ruleSummaries.map(row => {
                                        const rule = rulesById.get(row.ruleId);
                                        return <tr key={row.ruleId}>
                                            <td>
                                                {ruleLabel(row.ruleId)}
                                                <span className="analytics-table-sub">
                                                    {[rule ? cadenceLabel(rule) : null,
                                                        !isSingleBank ? rule?.accounts.map(account => account.piggy_bank_name).join(' + ') : null,
                                                        rule && rule.status !== 'active' ? rule.status : null,
                                                    ].filter(Boolean).join(' · ')}
                                                </span>
                                            </td>
                                            <td className="is-number">{row.count}</td>
                                            <td className={`is-number ${row.net >= 0 ? 'is-income' : 'is-spending'}`}>
                                                {reportInCharged && row.originalCurrency && row.originalNet != null
                                                    ? formatMoney(row.originalNet, row.originalCurrency)
                                                    : formatMoney(row.net, effectiveCurrency)}
                                            </td>
                                            <td className="is-optional">{formatDate(row.lastDay, dateFormat)}</td>
                                        </tr>;
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
                {inspectedRow && (
                    <PeriodTransactionsModal
                        period={inspectedRow.period}
                        scale={timeframe}
                        dateFormat={dateFormat}
                        displayCurrency={effectiveCurrency}
                        entries={inspectedEntries}
                        summary={{
                            income: inspectedRow.income,
                            expense: inspectedRow.expense,
                            balance: inspectedRow.balance,
                        }}
                        showBankBadge={!isSingleBank}
                        onPrev={inspectedIndex > 0 ? () => setInspectedPeriod(chartData[inspectedIndex - 1].period) : undefined}
                        onNext={inspectedIndex < chartData.length - 1 ? () => setInspectedPeriod(chartData[inspectedIndex + 1].period) : undefined}
                        onClose={() => setInspectedPeriod(null)}
                    />
                )}
            </>}
    </section>;
};
