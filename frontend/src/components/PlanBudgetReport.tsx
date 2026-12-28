import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatMoney } from '../utils/money';
import type { ItemReport, PlanReport } from '../utils/planningMath';

interface PlanBudgetReportProps {
    report: PlanReport;
    currency: string;
    hidden: boolean;
    sinceLabel: string;
    throughLabel: string;
}

/** Each kind has its own names and pair of colors. */
const SERIES = {
    cap: [
        { stack: 'planned', key: 'cap', name: 'Cap', color: 'var(--plan-cap)' },
        { stack: 'actual', key: 'spent', name: 'Spent', color: 'var(--plan-spent)' },
    ],
    target: [
        { stack: 'planned', key: 'target', name: 'Target', color: 'var(--plan-target)' },
        { stack: 'actual', key: 'saved', name: 'Saved', color: 'var(--plan-saved)' },
    ],
    goal: [
        { stack: 'planned', key: 'goal', name: 'Goal', color: 'var(--plan-goal)' },
        { stack: 'actual', key: 'added', name: 'Set aside', color: 'var(--plan-added)' },
    ],
} as const;

/** A row only holds the values of its own kind, so the tooltip never names the other one. */
const toRow = (item: ItemReport) => {
    const [planned, actual] = SERIES[item.kind];
    return { name: item.name, [planned.key]: item.available, [actual.key]: item.cycleActual };
};

/**
 * Each item's current cycle, with everything carried in since the plan's start date:
 * caps compare spending with what may be spent, targets compare savings with what must be saved, goals what was set aside with what they need.
 */
export const PlanBudgetReport = ({ report, currency, hidden, sinceLabel, throughLabel }: PlanBudgetReportProps) => {
    const money = (value: number) => (hidden ? '****' : formatMoney(value, currency));
    const data = report.items.map(toRow);
    const caps = report.items.filter(item => item.kind === 'cap');
    const targets = report.items.filter(item => item.kind === 'target');
    const goals = report.items.filter(item => item.kind === 'goal');
    const series = [...(caps.length > 0 ? SERIES.cap : []), ...(targets.length > 0 ? SERIES.target : []), ...(goals.length > 0 ? SERIES.goal : [])];
    const capLeft = report.capRemaining;

    return (
        <section className="glass-panel planning-report-card mb-8" aria-label="Plan report since start date">
            <div className="planning-report-header">
                <div>
                    <h2 className="text-xl font-bold">Plan Report</h2>
                    <p className="text-sm text-text-secondary">
                        {sinceLabel} – {throughLabel} · each item's current cycle, including what carried over
                    </p>
                </div>
                <div className="planning-report-totals">
                    {caps.length > 0 && (
                        <div className="planning-report-total">
                            <span className="planning-kpi-label">{capLeft >= 0 ? 'Caps: left' : 'Caps: over'}</span>
                            <strong className={`planning-kpi-value ${capLeft < 0 ? 'text-danger' : ''}`}>{money(Math.abs(capLeft))}</strong>
                        </div>
                    )}
                    {targets.length > 0 && (
                        <div className="planning-report-total">
                            <span className="planning-kpi-label">Targets: to save</span>
                            <strong className="planning-kpi-value">{money(report.targetToGo)}</strong>
                        </div>
                    )}
                    {goals.length > 0 && (
                        <div className="planning-report-total">
                            <span className="planning-kpi-label">Goals: to set aside</span>
                            <strong className="planning-kpi-value">{money(report.goalToGo)}</strong>
                        </div>
                    )}
                </div>
            </div>

            {data.length === 0 ? (
                <p className="text-text-secondary">Add plan items to see the report.</p>
            ) : (
                <>
                    {!hidden && (
                        <>
                        <div className="planning-report-plot" style={{ height: `${Math.max(160, data.length * 52 + 30)}px` }} aria-hidden="true">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 4 }} barGap={2}>
                                    <CartesianGrid strokeDasharray="4 4" stroke="var(--chart-grid)" horizontal={false} />
                                    <XAxis type="number" stroke="var(--chart-axis)" tickFormatter={value => formatMoney(Number(value), currency)} minTickGap={32} />
                                    <YAxis type="category" dataKey="name" stroke="var(--chart-axis)" width={96} tick={{ fontSize: 12 }} />
                                    <Tooltip
                                        cursor={{ fill: 'var(--chart-grid)' }}
                                        contentStyle={{ backgroundColor: 'var(--chart-tooltip-bg)', border: '2px solid var(--glass-border)', borderRadius: '14px', color: 'var(--text-primary)' }}
                                        itemSorter={entry => (entry.dataKey === 'cap' || entry.dataKey === 'target' || entry.dataKey === 'goal' ? 0 : 1)}
                                        itemStyle={{ color: 'var(--text-primary)' }}
                                        formatter={value => formatMoney(Number(value), currency)}
                                    />
                                    {series.map(({ stack, key, name, color }) => (
                                        <Bar key={key} dataKey={key} name={name} stackId={stack} fill={color} radius={[0, 6, 6, 0]} isAnimationActive={false} />
                                    ))}
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                        <div className="planning-report-legend" aria-hidden="true">
                            {series.map(({ key, name, color }) => (
                                <span key={key}><i style={{ background: color }} />{name}</span>
                            ))}
                        </div>
                        </>
                    )}
                    <ul className="planning-report-list">
                        {report.items.map(item => (
                            <li key={item.name}>
                                <span className="planning-report-name">{item.name}</span>
                                <span className="text-xs text-muted">
                                    {SERIES[item.kind][1].name} {money(item.cycleActual)} / {money(item.available)}
                                    {item.overflow > 0 && ` · ${money(item.overflow)} above the limit`}
                                </span>
                                {item.kind !== 'cap' ? (
                                    <strong className={item.remaining > 0 ? (item.status === 'behind' ? 'text-danger' : '') : 'text-success'}>
                                        {item.remaining > 0 ? `${money(item.remaining)} to go` : item.ahead > 0 ? `${money(item.ahead)} ahead` : item.status === 'full' ? 'Full' : 'Met'}
                                    </strong>
                                ) : (
                                    <strong className={item.remaining < 0 ? 'text-danger' : 'text-success'}>
                                        {item.remaining >= 0 ? `${money(item.remaining)} left` : `${money(-item.remaining)} over`}
                                    </strong>
                                )}
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </section>
    );
};
