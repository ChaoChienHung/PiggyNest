import { apiClient } from './client';
import type { Category } from '../types';

/** How many items use a category. */
export interface CategoryUsage {
    transactions: number;
    pending: number;
    recurring: number;
    plans: number;
}

/** Tells an open page (Settings is a dialog over it) to reload entries and totals. */
export const CATEGORIES_CHANGED = 'piggynest:categories-changed';

export const categoriesApi = {
    /**
     * Retrieves all spending categories registered to the logged-in user.
     */
    list: async (): Promise<Category[]> => {
        const { data } = await apiClient.get('/categories');
        return data;
    },
    /**
     * Creates a new categorical tag string.
     */
    create: async (name: string): Promise<Category> => {
        const { data } = await apiClient.post('/categories', { name });
        return data;
    },
    /** Renames a category on everything that uses it. */
    rename: async (id: number, new_name: string): Promise<Category> => {
        const { data } = await apiClient.put(`/categories/${id}`, { new_name });
        window.dispatchEvent(new Event(CATEGORIES_CHANGED));
        return data;
    },
    usage: async (id: number): Promise<CategoryUsage> => {
        const { data } = await apiClient.get(`/categories/${id}/usage`);
        return data;
    },
    /** Chooses whether a category's transactions count as income and spending. */
    setCountsInTotals: async (id: number, counts_in_totals: boolean): Promise<Category> => {
        const { data } = await apiClient.put(`/categories/${id}`, { counts_in_totals });
        window.dispatchEvent(new Event(CATEGORIES_CHANGED));
        return data;
    },
    /** Deletes a category; `moveTo` is where its entries go (null = no category). Entries are never deleted. */
    delete: async (id: number, moveTo: number | null): Promise<void> => {
        await apiClient.delete(`/categories/${id}`, { params: moveTo === null ? { clear: true } : { move_to: moveTo } });
        window.dispatchEvent(new Event(CATEGORIES_CHANGED));
    },
};
