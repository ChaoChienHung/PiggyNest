import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatMoney } from '../utils/money';
import type { ItemReport, PlanReport } from '../utils/planningMath';

interface PlanBudgetReportProps {
    report: PlanReport;
    currency: string;
    hidden: boolean;
    sinceLabel: string;
    throughLabel: string;
}

const actualColor = (item: ItemReport) => {
    if (item.kind === 'target') return item.status === 'met' ? 'var(--success)' : 'var(--accent-primary)';
    return item.remaining < 0 ? 'var(--danger)' : 'var(--accent-primary)';
};

/**
 * Each item's current cycle, with everything carried in since the plan's start date:
 * caps compare spending with what may be spent, targets compare savings with what must be saved.
 */
export const PlanBudgetReport = ({ report, currency, hidden, sinceLabel, throughLabel }: PlanBudgetReportProps) => {
    const money = (value: number) => (hidden ? '****' : formatMoney(value, currency));
    const data = report.items.map(item => ({
        name: item.name,
        limit: item.available,
        actual: item.cycleActual,
        item,
    }));
    const caps = report.items.filter(item => item.kind === 'cap');
    const targets = report.items.filter(item => item.kind === 'target');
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
                </div>
            </div>

            {data.length === 0 ? (
                <p className="text-text-secondary">Add plan items to see the report.</p>
            ) : (
                <>
                    {!hidden && (
                        <div className="planning-report-plot" style={{ height: `${Math.max(160, data.length * 52 + 56)}px` }} aria-hidden="true">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 4 }} barGap={2}>
                                    <CartesianGrid strokeDasharray="4 4" stroke="var(--chart-grid)" horizontal={false} />
                                    <XAxis type="number" stroke="var(--chart-axis)" tickFormatter={value => formatMoney(Number(value), currency)} minTickGap={32} />
                                    <YAxis type="category" dataKey="name" stroke="var(--chart-axis)" width={96} tick={{ fontSize: 12 }} />
                                    <Tooltip
                                        cursor={{ fill: 'var(--chart-grid)' }}
                                        contentStyle={{ backgroundColor: 'var(--chart-tooltip-bg)', border: '2px solid var(--glass-border)', borderRadius: '14px', color: 'var(--text-primary)' }}
                                        formatter={value => formatMoney(Number(value), currency)}
                                    />
                                    <Legend />
                                    <Bar dataKey="limit" name="Cap / Target" fill="var(--coin-gold)" radius={[0, 6, 6, 0]} isAnimationActive={false} />
                                    <Bar dataKey="actual" name="Spent / Saved" fill="var(--accent-primary)" radius={[0, 6, 6, 0]} isAnimationActive={false}>
                                        {data.map(row => <Cell key={row.name} fill={actualColor(row.item)} />)}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    )}
                    <ul className="planning-report-list">
                        {report.items.map(item => (
                            <li key={item.name}>
                                <span className="planning-report-name">{item.name}</span>
                                <span className="text-xs text-muted">
                                    {item.kind === 'target' ? 'Saved' : 'Spent'} {money(item.cycleActual)} / {money(item.available)}
                                </span>
                                {item.kind === 'target' ? (
                                    <strong className={item.remaining > 0 ? (item.status === 'behind' ? 'text-danger' : '') : 'text-success'}>
                                        {item.remaining > 0 ? `${money(item.remaining)} to go` : 'Met'}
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
