import { apiClient } from './client';
import type { SavingsPocket, SavingsPocketPayload } from '../types';

export const pocketsApi = {
    list: async (): Promise<SavingsPocket[]> => {
        const { data } = await apiClient.get('/planning/pockets');
        return data;
    },
    create: async (payload: SavingsPocketPayload & { piggy_bank_id: number }): Promise<SavingsPocket> => {
        const { data } = await apiClient.post('/planning/pockets', payload);
        return data;
    },
    update: async (pocketId: number, payload: SavingsPocketPayload): Promise<SavingsPocket> => {
        const { data } = await apiClient.put(`/planning/pockets/${pocketId}`, payload);
        return data;
    },
    remove: async (pocketId: number): Promise<void> => {
        await apiClient.delete(`/planning/pockets/${pocketId}`);
    },
};
