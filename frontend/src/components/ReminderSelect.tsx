import { ThemedSelect } from './ThemedSelect';

const DAYS = [1, 2, 3, 5, 7, 14, 30];

/** How many days before each run to be notified, or not at all. */
export const ReminderSelect = ({ id, value, onChange }: {
    id: string; value: number | null; onChange: (days: number | null) => void;
}) => (
    <ThemedSelect id={id} value={String(value ?? '')} onChange={days => onChange(days ? Number(days) : null)}
        options={[
            { value: '', label: 'No reminder' },
            ...(value === null || DAYS.includes(value) ? DAYS : [...DAYS, value].sort((a, b) => a - b))
                .map(days => ({ value: String(days), label: `${days} ${days === 1 ? 'day' : 'days'} before` })),
        ]} />
);
