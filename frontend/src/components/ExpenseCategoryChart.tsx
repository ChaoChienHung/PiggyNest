import { useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { formatMoney } from '../utils/money';
import { CATEGORY_COLORS } from '../utils/chartColors';
import { categoryPercentTenths, type CategoryAmount } from '../utils/categoryPercentages';

const COLORS = CATEGORY_COLORS;

interface ExpenseCategoryChartProps {
    data: CategoryAmount[];
    currency: string;
}

export const ExpenseCategoryChart = ({ data, currency }: ExpenseCategoryChartProps) => {
    const [hovered, setHovered] = useState<number | null>(null);
    const [selected, setSelected] = useState<number | null>(null);
    const sorted = [...data].filter(item => item.value > 0).sort((a, b) => b.value - a.value);
    const percentages = categoryPercentTenths(sorted);
    const detailIndex = hovered ?? selected;
    const detail = detailIndex !== null ? sorted[detailIndex] : null;
    const formatPct = (index: number) => `${(percentages[index] / 10).toFixed(1)}%`;
    const toggleSelected = (index: number) => setSelected(prev => (prev === index ? null : index));

    return (
        <div className="category-chart">
            <div className="category-chart-header">
                <h3 className="font-semibold text-text-secondary">Expense Categories</h3>
            </div>
            {sorted.length > 0 ? (
                <div className="category-chart-body">
                    <div className="category-chart-visual">
                        <div className="category-chart-plot">
                            <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                    <Pie
                                        data={sorted}
                                        cx="50%"
                                        cy="50%"
                                        outerRadius={86}
                                        labelLine={false}
                                        dataKey="value"
                                        onMouseEnter={(_, index) => setHovered(index)}
                                        onMouseLeave={() => setHovered(null)}
                                        onClick={(_, index) => toggleSelected(index)}
                                    >
                                        {sorted.map((item, index) => (
                                            <Cell
                                                key={item.name}
                                                fill={COLORS[index % COLORS.length]}
                                                fillOpacity={detailIndex === null || detailIndex === index ? 1 : 0.45}
                                            />
                                        ))}
                                    </Pie>
                                    <Tooltip content={({ active, payload }) => {
                                        if (!active || !payload?.length) return null;
                                        const entry = payload[0].payload as CategoryAmount;
                                        const index = sorted.findIndex(item => item.name === entry.name);
                                        if (index < 0) return null;
                                        return (
                                            <div className="category-slice-tooltip">
                                                <strong>{entry.name}</strong><br />
                                                {formatMoney(entry.value, currency)} ({formatPct(index)})
                                            </div>
                                        );
                                    }} />
                                </PieChart>
                            </ResponsiveContainer>
                        </div>
                        <p className="category-slice-detail" role="status" aria-live="polite">
                            {detail && detailIndex !== null
                                ? `${detail.name}: ${formatMoney(detail.value, currency)} (${formatPct(detailIndex)})`
                                : '\u00a0'}
                        </p>
                    </div>
                    <ul className="category-breakdown-list" aria-label="Expense category breakdown">
                        {sorted.map((item, index) => (
                            <li key={item.name}>
                                <button
                                    type="button"
                                    className={`category-list-row${detailIndex === index ? ' is-active' : ''}`}
                                    aria-pressed={selected === index}
                                    onMouseEnter={() => setHovered(index)}
                                    onMouseLeave={() => setHovered(null)}
                                    onFocus={() => setHovered(index)}
                                    onBlur={() => setHovered(null)}
                                    onClick={() => toggleSelected(index)}
                                >
                                    <span className="category-list-swatch" style={{ backgroundColor: COLORS[index % COLORS.length] }} aria-hidden="true" />
                                    <span className="category-list-name">{item.name}</span>
                                    <span className="category-list-amount">{formatMoney(item.value, currency)}</span>
                                    <span className="category-list-pct">{formatPct(index)}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : (
                <div className="category-chart-plot flex items-center justify-center text-muted text-sm">
                    No categorized expenses.
                </div>
            )}
        </div>
    );
};
