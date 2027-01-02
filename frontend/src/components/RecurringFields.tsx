import type { RecurrenceFrequency } from '../types';
import { formatDate, parseDate, todayIsoDate, type DateFormat } from '../utils/dates';
import { MONTH_DAYS, MONTH_NAMES, WEEKDAYS, daysInMonthNoLeap, repeatDayFrom, runAfter, type RepeatDay } from '../utils/recurrence';
import { draftInterval, firstRunOf, type RecurringDraft, type WhenDue } from '../utils/recurringDraft';
import { DateTextField } from './DateTextField';
import { ReminderSelect } from './ReminderSelect';
import { ThemedSelect } from './ThemedSelect';

interface RecurringFieldsProps {
    /** Keeps field ids apart when two forms are on one page. */
    idPrefix: string;
    draft: RecurringDraft;
    onChange: (draft: RecurringDraft) => void;
    /** The entry's date (YYYY-MM-DD), or null while it is not a real date. */
    entryDate: string | null;
    dateFormat: DateFormat;
    /** Charged in a currency other than the PiggyBank's, so every run needs confirming. */
    foreign?: boolean;
    /** An existing entry becomes the first run: the schedule repeats from its date and posts by itself. */
    fromEntry?: boolean;
}

const UNITS: Record<RecurrenceFrequency, string> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };

/** How a new schedule repeats, with a sentence saying what will happen. Shared by every add form. */
export const RecurringFields = ({ idPrefix, draft, onChange, entryDate, dateFormat, foreign = false, fromEntry = false }: RecurringFieldsProps) => {
    const { frequency } = draft;
    const interval = draftInterval(draft);
    const patch = (change: Partial<RecurringDraft>) => onChange({ ...draft, ...change });
    const baseDate = entryDate ?? todayIsoDate();
    const day = draft.day ?? repeatDayFrom(baseDate);
    const patchDay = (change: Partial<RepeatDay>) => patch({ day: { ...day, ...change } });
    const whenDue = foreign && draft.whenDue === 'post' ? 'confirm' : draft.whenDue;
    const picksDay = !fromEntry && whenDue !== 'varies' && frequency !== 'daily';

    const first = fromEntry ? baseDate : firstRunOf({ ...draft, whenDue }, baseDate);
    const next = foreign ? first : runAfter(first, frequency, interval);
    const end = draft.end.trim() ? parseDate(draft.end, dateFormat) : null;
    const cadence = interval === 1 ? `every ${UNITS[frequency]}` : `every ${interval} ${UNITS[frequency]}s`;
    const nextDay = formatDate(next, dateFormat);
    const arrival = whenDue === 'post' ? 'is added to the ledger by itself'
        : whenDue === 'confirm' ? 'waits in Pending for you to confirm'
        : 'waits in Pending until you enter its real date';
    const catchUp = next <= todayIsoDate() ? ' Runs already due are added right after saving.' : '';
    const summary = !entryDate ? 'Enter the date above to see the next run.'
        : end && end < next ? `No later run: the end date is before ${nextDay}.`
        : `${foreign ? 'Nothing is added now.' : 'This entry is the first run.'} ${foreign ? 'The first run' : 'The next'} is ${nextDay}, then ${cadence}${end ? ` until ${formatDate(end, dateFormat)}` : ''}. Each run ${arrival}.${catchUp}`;

    return (
        <div className="tx-extra-options recurring-fields">
            <div className="recurring-fields-grid">
                <div className="recurring-fields-cadence">
                    <label htmlFor={`${idPrefix}-interval`}>Repeat every</label>
                    <div className="recurring-fields-pair">
                        <div className="number-stepper">
                            <button type="button" className="number-stepper-btn" aria-label="Decrease repeat interval"
                                onClick={() => patch({ interval: String(Math.max(1, interval - 1)) })}>−</button>
                            <input id={`${idPrefix}-interval`} type="number" min="1" max="365" className="number-stepper-input"
                                value={draft.interval} onChange={event => patch({ interval: event.target.value })} />
                            <button type="button" className="number-stepper-btn" aria-label="Increase repeat interval"
                                onClick={() => patch({ interval: String(Math.min(365, interval + 1)) })}>+</button>
                        </div>
                        <ThemedSelect ariaLabel="Repeat unit" value={frequency}
                            onChange={value => patch({ frequency: value as RecurrenceFrequency })}
                            options={Object.entries(UNITS).map(([value, unit]) => ({ value, label: interval === 1 ? unit : `${unit}s` }))} />
                    </div>
                </div>
                {picksDay && (
                    <div>
                        <label htmlFor={`${idPrefix}-day`}>On</label>
                        <div className={frequency === 'yearly' ? 'recurring-fields-pair is-month-day' : undefined}>
                            {frequency === 'yearly' && (
                                <ThemedSelect ariaLabel="Repeat month" value={String(day.month)}
                                    onChange={value => patchDay({
                                        month: Number(value), monthDay: Math.min(day.monthDay, daysInMonthNoLeap(Number(value))),
                                    })}
                                    options={MONTH_NAMES.map((name, i) => ({ value: String(i + 1), label: name }))} />
                            )}
                            {frequency === 'weekly' ? (
                                <ThemedSelect id={`${idPrefix}-day`} ariaLabel="Repeat weekday" value={String(day.weekday)}
                                    onChange={value => patchDay({ weekday: Number(value) })}
                                    options={WEEKDAYS.map((name, i) => ({ value: String(i), label: name }))} />
                            ) : (
                                <ThemedSelect id={`${idPrefix}-day`} ariaLabel="Repeat day of month" value={String(day.monthDay)}
                                    onChange={value => patchDay({ monthDay: Number(value) })}
                                    options={(frequency === 'yearly'
                                        ? MONTH_DAYS.concat([29, 30, 31]).filter(d => d <= daysInMonthNoLeap(day.month))
                                        : MONTH_DAYS
                                    ).map(d => ({ value: String(d), label: `Day ${d}` }))} />
                            )}
                        </div>
                    </div>
                )}
                {!fromEntry && (
                    <div>
                        <label htmlFor={`${idPrefix}-when-due`}>When due</label>
                        <ThemedSelect id={`${idPrefix}-when-due`} value={whenDue} onChange={value => patch({ whenDue: value as WhenDue })}
                            options={[
                                ...(foreign ? [] : [{ value: 'post', label: 'Add by itself' }]),
                                { value: 'confirm', label: 'Ask me first' },
                                { value: 'varies', label: 'Ask me, date varies' },
                            ]} />
                    </div>
                )}
                <DateTextField id={`${idPrefix}-end`} label="End Date (optional)" value={draft.end}
                    onChange={value => patch({ end: value })} dateFormat={dateFormat} />
                <div>
                    <label htmlFor={`${idPrefix}-remind`}>Remind me (optional)</label>
                    <ReminderSelect id={`${idPrefix}-remind`} value={draft.remindDays} onChange={remindDays => patch({ remindDays })} />
                </div>
            </div>
            <p className="recurring-fields-summary" role="status">{summary}</p>
        </div>
    );
};
