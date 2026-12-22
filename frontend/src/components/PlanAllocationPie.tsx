import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import type { PlanPeriod } from '../types';
import { CATEGORY_COLORS } from '../utils/chartColors';
import { formatMoney } from '../utils/money';
import { PERIOD_LABELS, PLAN_PERIODS, type PlanPieSlice } from '../utils/planningMath';
import { ThemedSelect } from './ThemedSelect';

const UNPLANNED_COLOR = 'var(--text-muted)';

interface PlanAllocationPieProps {
    slices: PlanPieSlice[];
    currency: string;
    hidden: boolean;
    /** False when there is no income to turn shares into amounts yet. */
    showAmounts: boolean;
    displayPeriod: PlanPeriod;
    onDisplayPeriodChange: (period: PlanPeriod) => void;
}

/** Planned shares of income (not actual spending), with amounts in the chosen display period. */
export const PlanAllocationPie = ({
    slices, currency, hidden, showAmounts, displayPeriod, onDisplayPeriodChange,
}: PlanAllocationPieProps) => {
    const colorFor = (slice: PlanPieSlice, index: number) =>
        slice.isUnplanned ? UNPLANNED_COLOR : CATEGORY_COLORS[index % CATEGORY_COLORS.length];
    const money = (value: number) => (hidden ? '****' : formatMoney(value, currency));

    return (
        <section className="glass-panel planning-pie-card" aria-label="Planned allocation chart">
            <div className="planning-pie-header">
                <h2 className="text-xl font-bold">Planned Allocation</h2>
                {showAmounts && <ThemedSelect
                    ariaLabel="Amount basis"
                    className="analytics-select"
                    value={displayPeriod}
                    onChange={value => onDisplayPeriodChange(value as PlanPeriod)}
                    options={PLAN_PERIODS.map(period => ({
                        value: period,
                        label: PERIOD_LABELS[period],
                    }))}
                />}
            </div>
            <div className="planning-pie-body">
                <div className="planning-pie-plot" aria-hidden="true">
                    <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                            <Pie data={slices} dataKey="sharePct" nameKey="name" cx="50%" cy="50%" outerRadius="90%" isAnimationActive={false}>
                                {slices.map((slice, index) => (
                                    <Cell
                                        key={slice.key}
                                        fill={colorFor(slice, index)}
                                        fillOpacity={slice.isUnplanned ? 0.45 : 1}
                                    />
                                ))}
                            </Pie>
                            <Tooltip content={({ active, payload }) => {
                                if (!active || !payload?.length) return null;
                                const slice = payload[0].payload as PlanPieSlice;
                                return (
                                    <div className="category-slice-tooltip">
                                        <strong>{slice.name}</strong><br />
                                        {slice.sharePct}%{showAmounts && ` · ${money(slice.amount)}`}
                                    </div>
                                );
                            }} />
                        </PieChart>
                    </ResponsiveContainer>
                </div>
                <ul className="planning-pie-legend">
                    {slices.map((slice, index) => (
                        <li key={slice.key} className={slice.isUnplanned ? 'is-unplanned' : undefined}>
                            <span className="category-list-swatch" style={{ backgroundColor: colorFor(slice, index) }} aria-hidden="true" />
                            <span className="planning-pie-legend-name">{slice.name}</span>
                            <span className="planning-pie-legend-pct">{slice.sharePct}%</span>
                            {showAmounts && <span className="planning-pie-legend-amount">{money(slice.amount)}</span>}
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
};
