import { useEffect, useState } from 'react';
import { Pencil, Tags } from 'lucide-react';
import { categoriesApi, type CategoryUsage } from '../api/categories';
import { getApiError } from '../api/client';
import type { Category } from '../types';
import { ThemedSelect } from './ThemedSelect';

const NO_CATEGORY = 'NONE';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const usageText = (usage: CategoryUsage) => [
    usage.transactions && plural(usage.transactions, 'transaction', 'transactions'),
    usage.pending && plural(usage.pending, 'pending item', 'pending items'),
    usage.recurring && plural(usage.recurring, 'recurring schedule', 'recurring schedules'),
    usage.plans && plural(usage.plans, 'plan', 'plans'),
].filter(Boolean).join(', ');

/** The one row that is open, for renaming or for deleting. */
type OpenRow = { id: number; mode: 'rename'; name: string } | { id: number; mode: 'delete'; usage: CategoryUsage; moveTo: string };

/** Settings section: choose which categories count as income and spending, rename them, or delete them. */
export const CategorySettings = () => {
    const [categories, setCategories] = useState<Category[] | null>(null);
    const [open, setOpen] = useState<OpenRow | null>(null);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;
        categoriesApi.list().then(loaded => {
            if (active) setCategories(loaded);
        }).catch(err => {
            if (active) setError(getApiError(err, 'Could not load your categories.'));
        });
        return () => { active = false; };
    }, []);

    const run = async (action: () => Promise<void>, failure: string) => {
        if (busy) return;
        setBusy(true);
        setMessage('');
        setError('');
        try {
            await action();
        } catch (err) {
            setError(getApiError(err, failure));
        } finally {
            setBusy(false);
        }
    };

    const replace = (saved: Category) => setCategories(current => current
        ?.map(item => (item.id === saved.id ? saved : item)).sort((a, b) => a.name.localeCompare(b.name)) ?? null);

    const changeCounts = (category: Category, counts: boolean) => run(async () => {
        replace(await categoriesApi.setCountsInTotals(category.id, counts));
    }, `Could not change ${category.name}.`);

    const rename = (category: Category, name: string) => run(async () => {
        if (name.trim() !== category.name) {
            const saved = await categoriesApi.rename(category.id, name.trim());
            replace(saved);
            setMessage(`Renamed ${category.name} to ${saved.name}.`);
        }
        setOpen(null);
    }, `Could not rename ${category.name}.`);

    const askDelete = (category: Category) => run(async () => {
        setOpen({ id: category.id, mode: 'delete', usage: await categoriesApi.usage(category.id), moveTo: '' });
    }, `Could not check what uses ${category.name}.`);

    const remove = (category: Category, moveTo: string) => run(async () => {
        await categoriesApi.delete(category.id, moveTo === NO_CATEGORY || !moveTo ? null : Number(moveTo));
        setCategories(current => current?.filter(item => item.id !== category.id) ?? null);
        setMessage(`Deleted ${category.name}.`);
        setOpen(null);
    }, `Could not delete ${category.name}.`);

    const closeOnEscape = (event: React.KeyboardEvent) => {
        // An open dropdown takes Escape for itself; otherwise close this row, not all of Settings.
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        setOpen(null);
    };

    const cancelButton = <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setOpen(null)}>Cancel</button>;

    const renderRow = (category: Category) => {
        if (open?.id === category.id && open.mode === 'rename') {
            return (
                <form className="settings-category-form" onKeyDown={closeOnEscape}
                    onSubmit={event => { event.preventDefault(); rename(category, open.name); }}>
                    <input type="text" className="input-field" aria-label={`New name for ${category.name}`} required maxLength={100} autoFocus
                        value={open.name} onChange={event => setOpen({ ...open, name: event.target.value })} />
                    <button type="submit" className="btn btn-primary" disabled={busy || !open.name.trim()}>Save</button>
                    {cancelButton}
                </form>
            );
        }
        if (open?.id === category.id && open.mode === 'delete') {
            const used = usageText(open.usage);
            return (
                <form className="settings-category-form" onKeyDown={closeOnEscape}
                    onSubmit={event => { event.preventDefault(); remove(category, open.moveTo); }}>
                    <p className="text-sm">
                        {used
                            ? <><strong>{category.name}</strong> is used by {used}. Choose where its entries go. Amounts and balances stay the same.</>
                            : <>Delete <strong>{category.name}</strong>? Nothing uses it.</>}
                    </p>
                    {used && (
                        <ThemedSelect ariaLabel={`Move ${category.name} entries to`} value={open.moveTo}
                            onChange={moveTo => setOpen({ ...open, moveTo })}
                            options={[
                                { value: '', label: 'Move to...', disabled: true },
                                { value: NO_CATEGORY, label: 'No Category' },
                                ...(categories ?? []).filter(item => item.id !== category.id)
                                    .map(item => ({ value: String(item.id), label: item.name })),
                            ]} />
                    )}
                    <button type="submit" className="btn btn-primary" disabled={busy || (!!used && !open.moveTo)}>
                        {used ? 'Move and delete' : 'Delete'}
                    </button>
                    {cancelButton}
                </form>
            );
        }
        return (
            <>
                <label className="settings-category-option">
                    <input type="checkbox" checked={category.counts_in_totals} disabled={busy}
                        onChange={event => changeCounts(category, event.target.checked)} />
                    <span>{category.name}</span>
                </label>
                <button type="button" className="settings-category-action" disabled={busy} aria-label={`Rename ${category.name}`} title="Rename"
                    onClick={() => { setMessage(''); setError(''); setOpen({ id: category.id, mode: 'rename', name: category.name }); }}>
                    <Pencil size={15} aria-hidden="true" />
                </button>
                <button type="button" className="settings-category-action" disabled={busy} aria-label={`Delete ${category.name}`} title="Delete"
                    onClick={() => askDelete(category)}>✕</button>
            </>
        );
    };

    return (
        <div className="glass-panel p-8 mb-8">
            <h2 id="category-settings-title" className="text-xl font-semibold mb-2 flex items-center gap-2">
                <Tags size={20} className="text-accent-primary" /> Categories
            </h2>
            <p className="text-text-secondary text-sm mb-6">
                Checked categories count as income and spending. Uncheck ones that only pass through, such as money you lend or hold for someone. Balances always include every transaction.
            </p>
            {message && <p className="mb-4 text-success" role="status">{message}</p>}
            {error && <p className="mb-4 text-danger" role="alert">{error}</p>}
            {categories?.length === 0 && <p className="text-sm text-muted">No categories yet.</p>}
            {!!categories?.length && (
                <ul className="settings-category-list" aria-labelledby="category-settings-title">
                    {categories.map(category => (
                        <li key={category.id} className={`settings-category-row${open?.id === category.id ? ' is-open' : ''}`}>
                            {renderRow(category)}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};
