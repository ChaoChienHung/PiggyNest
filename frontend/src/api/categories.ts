import { apiClient } from './client';
import type { Category } from '../types';

/** Tells an open page (Settings is a dialog over it) to reload what its totals count. */
export const CATEGORY_TOTALS_CHANGED = 'piggynest:category-totals-changed';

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
    /**
     * Updates/renames an existing category by its ID.
     */
    update: async (id: number, new_name: string): Promise<Category> => {
        const { data } = await apiClient.put(`/categories/${id}`, { new_name });
        return data;
    },
    /** Chooses whether a category's transactions count as income and spending. */
    setCountsInTotals: async (id: number, counts_in_totals: boolean): Promise<Category> => {
        const { data } = await apiClient.put(`/categories/${id}`, { counts_in_totals });
        window.dispatchEvent(new Event(CATEGORY_TOTALS_CHANGED));
        return data;
    },
    /**
     * Delete a category by its ID. Note this does not delete transactions containing the string.
     */
    delete: async (id: number): Promise<void> => {
        await apiClient.delete(`/categories/${id}`);
    }
};
