import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatMoney } from '../utils/money';
import type { PlanReport } from '../utils/planningMath';

interface PlanBudgetReportProps {
    report: PlanReport;
    currency: string;
    hidden: boolean;
    sinceLabel: string;
    throughLabel: string;
}

/** Cumulative budget vs actual spending per item from the plan's start date. */
export const PlanBudgetReport = ({ report, currency, hidden, sinceLabel, throughLabel }: PlanBudgetReportProps) => {
    const money = (value: number) => (hidden ? '****' : formatMoney(value, currency));
    const data = report.items.map(item => ({
        name: item.name,
        budget: item.cumulativeBudget,
        spent: item.cumulativeSpent,
        remaining: item.remaining,
    }));
    const overall = report.totalRemaining;

    return (
        <section className="glass-panel planning-report-card mb-8" aria-label="Budget report since start date">
            <div className="planning-report-header">
                <div>
                    <h2 className="text-xl font-bold">Budget Report</h2>
                    <p className="text-sm text-text-secondary">
                        {sinceLabel} – {throughLabel} · {report.cycleCount} {report.cycleCount === 1 ? 'cycle' : 'cycles'} · unspent budget rolls over
                    </p>
                </div>
                <div className="planning-report-total">
                    <span className="planning-kpi-label">{overall >= 0 ? 'Left overall' : 'Over overall'}</span>
                    <strong className={`planning-kpi-value ${overall < 0 ? 'text-danger' : ''}`}>{money(Math.abs(overall))}</strong>
                    <span className="text-xs text-muted">Spent {money(report.totalSpent)} of {money(report.totalBudget)}</span>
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
                                    <Bar dataKey="budget" name="Budget" fill="var(--coin-gold)" radius={[0, 6, 6, 0]} isAnimationActive={false} />
                                    <Bar dataKey="spent" name="Spent" fill="var(--accent-primary)" radius={[0, 6, 6, 0]} isAnimationActive={false}>
                                        {data.map(item => (
                                            <Cell key={item.name} fill={item.remaining < 0 ? 'var(--danger)' : 'var(--accent-primary)'} />
                                        ))}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    )}
                    <ul className="planning-report-list">
                        {report.items.map(item => (
                            <li key={item.name}>
                                <span className="planning-report-name">{item.name}</span>
                                <span className="text-xs text-muted">{money(item.cumulativeSpent)} / {money(item.cumulativeBudget)}</span>
                                <strong className={item.remaining < 0 ? 'text-danger' : 'text-success'}>
                                    {item.remaining >= 0 ? `${money(item.remaining)} left` : `${money(-item.remaining)} over`}
                                </strong>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </section>
    );
};
