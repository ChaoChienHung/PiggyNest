import { apiClient } from './client';
import type { FinanceNote, FinanceNotePayload } from '../types';

export const notesApi = {
    list: async (): Promise<FinanceNote[]> => {
        const { data } = await apiClient.get('/notes');
        return data;
    },
    create: async (payload: FinanceNotePayload): Promise<FinanceNote> => {
        const { data } = await apiClient.post('/notes', payload);
        return data;
    },
    update: async (id: number, payload: Partial<FinanceNotePayload>): Promise<FinanceNote> => {
        const { data } = await apiClient.put(`/notes/${id}`, payload);
        return data;
    },
    remove: async (id: number): Promise<void> => {
        await apiClient.delete(`/notes/${id}`);
    },
};
