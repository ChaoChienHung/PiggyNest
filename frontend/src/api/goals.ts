import { apiClient } from './client';
import type { SavingsGoal, SavingsGoalPayload } from '../types';

export const goalsApi = {
    list: async (): Promise<SavingsGoal[]> => {
        const { data } = await apiClient.get('/planning/goals');
        return data;
    },
    create: async (payload: SavingsGoalPayload & { currency: string }): Promise<SavingsGoal> => {
        const { data } = await apiClient.post('/planning/goals', payload);
        return data;
    },
    update: async (goalId: number, payload: SavingsGoalPayload): Promise<SavingsGoal> => {
        const { data } = await apiClient.put(`/planning/goals/${goalId}`, payload);
        return data;
    },
    remove: async (goalId: number): Promise<void> => {
        await apiClient.delete(`/planning/goals/${goalId}`);
    },
};
