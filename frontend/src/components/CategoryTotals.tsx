import { useEffect, useState } from 'react';
import { Tags } from 'lucide-react';
import { categoriesApi } from '../api/categories';
import { getApiError } from '../api/client';
import type { Category } from '../types';

/** Settings section: which categories count as income and spending. */
export const CategoryTotals = () => {
    const [categories, setCategories] = useState<Category[] | null>(null);
    const [savingId, setSavingId] = useState<number | null>(null);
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

    const change = async (category: Category, counts: boolean) => {
        setSavingId(category.id);
        setError('');
        try {
            const saved = await categoriesApi.setCountsInTotals(category.id, counts);
            setCategories(current => current?.map(item => (item.id === saved.id ? saved : item)) ?? null);
        } catch (err) {
            setError(getApiError(err, `Could not change ${category.name}.`));
        } finally {
            setSavingId(null);
        }
    };

    return (
        <div className="glass-panel p-8 mb-8">
            <h2 id="category-totals-title" className="text-xl font-semibold mb-2 flex items-center gap-2">
                <Tags size={20} className="text-accent-primary" /> Income and spending
            </h2>
            <p className="text-text-secondary text-sm mb-6">
                Checked categories count as income and spending. Uncheck ones that only pass through, such as money you lend or hold for someone. Balances always include every transaction.
            </p>
            {error && <p className="mb-4 text-danger" role="alert">{error}</p>}
            {categories?.length === 0 && <p className="text-sm text-muted">No categories yet.</p>}
            {!!categories?.length && (
                <div className="settings-category-list" role="group" aria-labelledby="category-totals-title">
                    {categories.map(category => (
                        <label key={category.id} className="settings-category-option">
                            <input
                                type="checkbox"
                                checked={category.counts_in_totals}
                                disabled={savingId !== null}
                                onChange={event => change(category, event.target.checked)}
                            />
                            <span>{category.name}</span>
                        </label>
                    ))}
                </div>
            )}
        </div>
    );
};
